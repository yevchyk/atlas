import { cellAt, type FieldGrid, ground, solid } from "@atlas/battle/field";
import { createRng, type FieldMap } from "@atlas/shared";
import {
  BufferGeometry,
  Color,
  DodecahedronGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  type IUniform,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
} from "three";
import { noiseField } from "./grain";

/** The field is cut into so many blocks a side: those out of sight are not drawn. */
const blocks = 5;
/** Metres: beyond this grass is only a colour of the ground. */
const seen = 120;

/** A tuft: blades that lean out of one root, dark at the bottom. */
function tuft(blades: number, seed: number): BufferGeometry {
  const rng = createRng(seed);
  const r = () => rng.int(0, 1000) / 1000;
  const [at, tint, up]: [number[], number[], number[]] = [[], [], []];
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + r();
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    const root = 0.04 + r() * 0.16;
    const high = 0.16 + r() * 0.24;
    const lean = 0.1 + r() * 0.2;
    const half = 0.035 + r() * 0.025;
    at.push(cos * root - sin * half, 0, sin * root + cos * half);
    at.push(cos * root + sin * half, 0, sin * root - cos * half);
    at.push(cos * (root + lean), high, sin * (root + lean));
    tint.push(0.5, 0.5, 0.46, 0.5, 0.5, 0.46, 1, 1, 0.92);
    // Lit as the ground under it: grass on a field does not glitter blade by blade.
    for (let k = 0; k < 3; k++) up.push(cos * 0.25, 1, sin * 0.25);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(at, 3));
  g.setAttribute("color", new Float32BufferAttribute(tint, 3));
  g.setAttribute("normal", new Float32BufferAttribute(up, 3));
  return g;
}

export interface Scatter {
  group: Group;
  /** Seconds: the wind goes over the grass. */
  setTime(seconds: number): void;
  dispose(): void;
}

/** Grass, weeds along the roads and stones: small things that tell the eye how large a fighter is. */
export function createScatter(map: FieldMap, grid: FieldGrid, count: number): Scatter {
  const group = new Group();
  const rng = createRng(77);
  const r = () => rng.int(0, 100_000) / 100_000;
  const half = map.size / 200;
  const patches = noiseField(31, 14);
  const time: IUniform<number> = { value: 0 };
  const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float gust = sin(uTime * 1.7 + root.x * 0.21 + root.z * 0.13) * 0.5 + sin(uTime * 3.1 + root.x * 0.9) * 0.2;
        transformed.x += gust * position.y * position.y * 0.55;
        // Far tufts sink into the ground instead of vanishing at once.
        transformed *= 1.0 - smoothstep(${(seen * 0.6).toFixed(1)}, ${seen.toFixed(1)}, distance(cameraPosition, root));`,
      );
    // Both faces of a blade take the light of the ground: turned away from the eye it must not go black.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;",
    );
  };
  const stone = new MeshLambertMaterial({ color: "#8a8677", flatShading: true });
  const blade = tuft(11, 5);
  const rock = new DodecahedronGeometry(0.2, 0);

  type Spot = { at: Matrix4; color: Color };
  const grass = new Map<number, Spot[]>();
  const rocks: Matrix4[] = [];
  const turn = new Quaternion();
  const axis = new Vector3(0, 1, 0);
  const [green, straw, weed] = [new Color("#7f8c48"), new Color("#b5a86a"), new Color("#66793f")];
  for (let i = 0, tries = 0; i < count && tries < count * 6; tries++) {
    const [x, y] = [r() * map.size, r() * map.size];
    const cell = cellAt(grid, { x, y });
    const kind = grid.ground[cell];
    if (solid(grid, cell) || (kind !== ground.open && kind !== ground.park)) continue;
    const thick = patches((x / map.size) * 14, (y / map.size) * 14);
    if (r() > thick * 1.25 - 0.18) continue;
    const at = new Vector3(x / 100 - half, 0, y / 100 - half);
    turn.setFromAxisAngle(axis, r() * 6.28);
    if (r() < 0.03) {
      const s = 0.6 + r() * 1.5;
      rocks.push(new Matrix4().compose(at, turn, new Vector3(s, s * 0.6, s * 1.2)));
      continue;
    }
    const s = 0.7 + r() * 0.7;
    const color = green.clone().lerp(r() < 0.5 ? straw : weed, r() * 0.8);
    const block = Math.floor((x / map.size) * blocks) * blocks + Math.floor((y / map.size) * blocks);
    const list = grass.get(block) ?? [];
    list.push({ at: new Matrix4().compose(at, turn, new Vector3(s, s * (0.8 + r() * 0.5), s)), color });
    grass.set(block, list);
    i++;
  }
  const meshes: InstancedMesh[] = [];
  for (const list of grass.values()) {
    const mesh = new InstancedMesh(blade, material, list.length);
    list.forEach((spot, i) => {
      mesh.setMatrixAt(i, spot.at);
      mesh.setColorAt(i, spot.color);
    });
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    meshes.push(mesh);
  }
  if (rocks.length > 0) {
    const mesh = new InstancedMesh(rock, stone, rocks.length);
    rocks.forEach((m, i) => void mesh.setMatrixAt(i, m));
    mesh.receiveShadow = true;
    meshes.push(mesh);
  }
  group.add(...meshes);
  return {
    group,
    setTime(seconds) {
      time.value = seconds;
    },
    dispose() {
      for (const m of meshes) m.dispose();
      blade.dispose();
      rock.dispose();
      material.dispose();
      stone.dispose();
      group.removeFromParent();
    },
  };
}
