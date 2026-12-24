import { createRng, type FieldMap } from "@atlas/shared";
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  type IUniform,
  Matrix4,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Quaternion,
  RGBADepthPacking,
  SRGBColorSpace,
  Vector3,
} from "three";
import { Shape } from "./shape";
import { openLeaves } from "./sight";
import { surface } from "./tiles";

/** One twig of leaves, drawn once; every crown is made of its copies. */
function leafPicture(needles: boolean): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const c = canvas.getContext("2d");
  if (c) {
    const rng = createRng(needles ? 5 : 3);
    const r = (n: number) => rng.int(0, 999) / 1000 - 0.5 + n;
    c.translate(128, 128);
    const count = needles ? 190 : 125;
    for (let i = 0; i < count; i++) {
      const a = r(0.5) * Math.PI * 2;
      const far = Math.sqrt(r(0.5)) * 104;
      const [x, y] = [Math.cos(a) * far, Math.sin(a) * far * (needles ? 0.72 : 1)];
      const light = 118 + r(0.5) * 96 - (y / 104) * 22;
      c.save();
      c.translate(x, y);
      c.rotate(needles ? r(0) * 0.9 + Math.PI / 2 : a + r(0) * 2.2);
      c.fillStyle = `rgb(${light},${light},${light})`;
      c.beginPath();
      if (needles) c.ellipse(0, 0, 21, 3.4, 0, 0, Math.PI * 2);
      else c.ellipse(0, 0, 15, 8, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
  }
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 2;
  return t;
}

interface Species {
  high: number;
  /** Lumps of the crown: x, y, z, radius. */
  lumps: ReadonlyArray<readonly [number, number, number, number]>;
  cards: number;
  card: number;
  trunk: number;
  needles: boolean;
}

const species: Record<"oak" | "poplar" | "spruce", Species> = {
  oak: {
    high: 9,
    lumps: [
      [0, 6.4, 0, 2.5],
      [1.7, 5.3, 0.7, 1.9],
      [-1.6, 5.1, 1, 1.9],
      [0.3, 5, -1.8, 1.8],
      [-0.4, 7.8, 0.3, 1.5],
    ],
    cards: 58,
    card: 2.5,
    trunk: 0.32,
    needles: false,
  },
  poplar: {
    high: 13,
    lumps: [
      [0, 2.9, 0, 1.15],
      [0.2, 4.4, 0.1, 1.5],
      [-0.15, 6, 0.1, 1.55],
      [0.1, 7.6, -0.15, 1.45],
      [0, 9.2, 0.1, 1.2],
      [0, 10.8, 0, 0.9],
      [0, 12, 0, 0.5],
    ],
    cards: 62,
    card: 2,
    trunk: 0.26,
    needles: false,
  },
  spruce: {
    high: 12,
    lumps: [
      [0, 1.8, 0, 2.6],
      [0, 3, 0, 2.4],
      [0, 4.1, 0, 2.15],
      [0, 5.2, 0, 1.9],
      [0, 6.2, 0, 1.65],
      [0, 7.2, 0, 1.4],
      [0, 8.1, 0, 1.15],
      [0, 9, 0, 0.95],
      [0, 9.8, 0, 0.75],
      [0, 10.5, 0, 0.6],
      [0, 11.1, 0, 0.45],
    ],
    cards: 84,
    card: 2.5,
    trunk: 0.24,
    needles: true,
  },
};

/** Quads scattered over the lumps. Their normals point out of the crown, so it is lit as one soft body. */
function crown(s: Species, seed: number): BufferGeometry {
  const rng = createRng(seed);
  const r = () => rng.int(0, 2000) / 1000 - 1;
  const [position, normal, uv, color, index] = [[], [], [], [], []] as number[][] as [
    number[],
    number[],
    number[],
    number[],
    number[],
  ];
  const total = s.lumps.reduce((sum, l) => sum + l[3] ** 2, 0);
  const out = new Vector3();
  const [a, b] = [new Vector3(), new Vector3()];
  const lowest = Math.min(...s.lumps.map((l) => l[1] - l[3]));
  for (const [lx, ly, lz, lr] of s.lumps) {
    const n = Math.max(4, Math.round((s.cards * lr ** 2) / total));
    for (let i = 0; i < n; i++) {
      // Even spread over a ball, then a little chance.
      const y = 1 - (2 * (i + 0.5)) / n;
      const turn = i * 2.39996 + r() * 0.4;
      const ring = Math.sqrt(1 - y * y);
      out.set(Math.cos(turn) * ring + r() * 0.12, y, Math.sin(turn) * ring + r() * 0.12).normalize();
      // Branches of a spruce hang in rings, one under another.
      const reach = s.needles ? 0.62 : 0.8;
      const c = [lx + out.x * lr * reach, ly + out.y * lr * (s.needles ? 0.22 : 0.7), lz + out.z * lr * reach] as const;
      a.set(r(), r() * 0.6, r())
        .cross(out)
        .normalize();
      b.crossVectors(out, a);
      // Tilted between "facing out" and "standing", so that from above and from the side there are leaves.
      const tilt = 0.35 + 0.3 * r();
      b.addScaledVector(out, tilt).normalize();
      if (s.needles) {
        const l = Math.hypot(out.x, out.z) || 1;
        a.set(-out.z / l, r() * 0.2, out.x / l).normalize();
        b.set(out.x / l, -0.62 + r() * 0.12, out.z / l).normalize();
      }
      const half = (s.card / 2) * (0.8 + 0.25 * r()) * (s.needles ? 0.42 + 0.58 * (lr / 2.6) : 1);
      const base = position.length / 3;
      const deep = 0.5 + 0.5 * Math.min(1, (c[1] - lowest) / (s.high - lowest));
      for (const [p, q] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        position.push(
          c[0] + (a.x * p + b.x * q) * half,
          c[1] + (a.y * p + b.y * q) * half,
          c[2] + (a.z * p + b.z * q) * half,
        );
        const nx = out.x + (a.x * p + b.x * q) * 0.35;
        const ny = out.y + (a.y * p + b.y * q) * 0.35 + 0.35;
        const nz = out.z + (a.z * p + b.z * q) * 0.35;
        const l = Math.hypot(nx, ny, nz);
        normal.push(nx / l, ny / l, nz / l);
        uv.push((p + 1) / 2, (q + 1) / 2);
        color.push(deep, deep, deep);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new Float32BufferAttribute(color, 3));
  g.setIndex(index);
  return g;
}

function trunk(s: Species): BufferGeometry {
  const shape = new Shape().dye("#8d7a66");
  const top = (s.lumps[0]?.[1] ?? 4) + 0.5;
  shape.turned(
    0,
    -0.2,
    0,
    [
      [s.trunk * 1.7, 0],
      [s.trunk * 1.1, 0.7],
      [s.trunk * 0.85, top * 0.6],
      [s.trunk * 0.4, top],
    ],
    7,
  );
  return shape.build();
}

const autumn = ["#6f7f3c", "#5f7238", "#7c8440", "#8c7f38", "#a9772f", "#b5652c", "#99502a", "#5a6b36"];
const evergreen = ["#3f5638", "#47603c", "#384e36"];

export interface Place {
  kind: keyof typeof species;
  x: number;
  z: number;
  scale: number;
  /** Height of the ground; a field is flat. */
  y?: number;
}

/** Real trees from the map, groves in the parks, gardens behind the houses and a forest beyond the field. */
export function treePlaces(
  map: FieldMap,
  isFree: (x: number, y: number, reach: number) => boolean,
  share: number,
): Place[] {
  const rng = createRng(map.buildings.length * 7 + map.trees.length);
  const half = map.size / 200;
  const places: Place[] = [];
  const r = () => rng.int(0, 999) / 1000;
  const add = (x: number, z: number, wild: boolean) => {
    const roll = r();
    const kind = wild ? (roll < 0.5 ? "spruce" : "oak") : roll < 0.72 ? "oak" : roll < 0.86 ? "poplar" : "spruce";
    places.push({ kind, x, z, scale: 0.72 + r() * 0.5 });
  };
  for (let i = 0; i + 1 < map.trees.length; i += 2) {
    const [x, y] = [map.trees[i] as number, map.trees[i + 1] as number];
    if (isFree(x, y, 1)) add(x / 100 - half, y / 100 - half, false);
  }
  const inPark = (x: number, y: number) =>
    map.parks.some((p) => {
      let odd = false;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const [xi, yi, xj, yj] = [p[i], p[i + 1], p[j], p[j + 1]] as [number, number, number, number];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
      }
      return odd;
    });
  // Trees stay out of the way: thin on open ground, thicker in parks.
  for (let i = 0; i < 1500 * share; i++) {
    const [x, y] = [rng.int(0, map.size - 1), rng.int(0, map.size - 1)];
    const park = inPark(x, y);
    if (!isFree(x, y, park ? 2 : 3) || r() > (park ? 0.4 : 0.13)) continue;
    add(x / 100 - half, y / 100 - half, false);
  }
  for (let i = 0; i < 620 * share; i++) {
    const a = r() * Math.PI * 2;
    const far = half * (1.12 + r() * 0.95);
    const [x, z] = [Math.cos(a) * far * 1.18, Math.sin(a) * far * 1.18];
    if (Math.max(Math.abs(x), Math.abs(z)) > half + 5) add(x, z, true);
  }
  return places;
}

export interface Trees {
  group: Group;
  setTime(seconds: number): void;
  dispose(): void;
}

export async function createTrees(places: readonly Place[]): Promise<Trees> {
  const group = new Group();
  const wood = new MeshStandardMaterial({ vertexColors: true, map: await surface("planks"), roughness: 0.95 });
  const time: IUniform<number> = { value: 0 };
  const undo: Array<() => void> = [() => wood.dispose()];
  const tint = new Color();
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const up = new Vector3(0, 1, 0);
  for (const [kind, s] of Object.entries(species) as Array<[keyof typeof species, Species]>) {
    const own = places.filter((p) => p.kind === kind);
    if (own.length === 0) continue;
    const picture = leafPicture(s.needles);
    const leaf = new MeshStandardMaterial({
      map: picture,
      vertexColors: true,
      alphaTest: 0.42,
      side: DoubleSide,
      roughness: 0.86,
    });
    const sway = (shader: { uniforms: Record<string, IUniform>; vertexShader: string }) => {
      shader.uniforms.uTime = time;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float gust = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.09;
          transformed.x += sin(uTime * 1.1 + gust + position.y * 0.35) * 0.012 * position.y;
          transformed.z += sin(uTime * 1.7 + gust * 1.3 + position.x) * 0.018 * position.y * 0.6;`,
        );
    };
    leaf.alphaToCoverage = true;
    leaf.onBeforeCompile = (shader) => {
      sway(shader);
      openLeaves(shader);
      // Leaves have no back side: light passes through them.
      shader.fragmentShader = shader.fragmentShader
        .replace("float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;", "float faceDirection = 1.0;")
        .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal);");
    };
    const shade = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: picture, alphaTest: 0.42 });
    const [leaves, stem] = [crown(s, 17), trunk(s)];
    const crowns = new InstancedMesh(leaves, leaf, own.length);
    const stems = new InstancedMesh(stem, wood, own.length);
    own.forEach((p, i) => {
      turn.setFromAxisAngle(up, (i * 2.4) % 6.283);
      matrix.compose(
        new Vector3(p.x, p.y ?? 0, p.z),
        turn,
        new Vector3(p.scale, p.scale * (0.9 + ((i * 7) % 10) / 40), p.scale),
      );
      crowns.setMatrixAt(i, matrix);
      stems.setMatrixAt(i, matrix);
      const list = kind === "spruce" ? evergreen : autumn;
      tint.set(list[(i * 5 + Math.floor(Math.abs(p.x))) % list.length] as string).multiplyScalar(1.5);
      crowns.setColorAt(i, tint);
    });
    crowns.customDepthMaterial = shade;
    crowns.castShadow = stems.castShadow = true;
    crowns.receiveShadow = true;
    crowns.frustumCulled = stems.frustumCulled = false;
    group.add(crowns, stems);
    undo.push(() => {
      for (const x of [picture, leaf, shade, leaves, stem, crowns, stems]) x.dispose();
    });
  }
  return {
    group,
    setTime(seconds) {
      time.value = seconds;
    },
    dispose() {
      for (const f of undo) f();
      group.removeFromParent();
    },
  };
}
