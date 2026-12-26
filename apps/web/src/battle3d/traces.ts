import { cellAt, type FieldGrid, ground, solid } from "@atlas/battle/field";
import { createRng, type FieldMap } from "@atlas/shared";
import {
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector3,
} from "three";
import painted from "./art/marks.webp";

export type TraceKind = "scorch" | "mud" | "puddle" | "ruts" | "trample" | "litter" | "leaves";

/** Pictures of `art/marks.webp`, four in a row. */
const pictures: Record<TraceKind, readonly number[]> = {
  scorch: [0, 1],
  mud: [2],
  puddle: [3],
  ruts: [4],
  trample: [5],
  litter: [6],
  leaves: [7],
};

/** Traces of the battle itself: the oldest make room for new ones. */
const fresh = 64;
/** Seconds a new trace takes to show. */
const comes = 0.7;

interface Spot {
  kind: TraceKind;
  x: number;
  z: number;
  /** Metres across. */
  size: number;
  strength: number;
}

const up = new Vector3(0, 1, 0);
const flat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);

/** What lay on the field before the battle: rain in the hollows, wheel tracks, leaves under the trees. */
function before(map: FieldMap, grid: FieldGrid, count: number): Spot[] {
  const rng = createRng(4_111);
  const r = () => rng.int(0, 100_000) / 100_000;
  const half = map.size / 200;
  const spots: Spot[] = [];
  const at = (kind: TraceKind, x: number, y: number, size: number, strength: number) =>
    spots.push({ kind, x: x / 100 - half, z: y / 100 - half, size, strength });
  for (let tries = 0; spots.length < count && tries < count * 8; tries++) {
    const [x, y] = [r() * map.size, r() * map.size];
    const cell = cellAt(grid, { x, y });
    const kind = grid.ground[cell];
    if (solid(grid, cell) || kind === ground.bridge || (grid.room[cell] as number) < 3) continue;
    const luck = r();
    if (kind === ground.street) {
      if (luck < 0.3) at("puddle", x, y, 2.6 + r() * 2.2, 0.55);
      else if (luck < 0.42) at("leaves", x, y, 1.6 + r() * 0.7, 0.8);
    } else if (luck < 0.34) at("trample", x, y, 5 + r() * 4, 0.16);
    else if (luck < 0.6) at("mud", x, y, 3.4 + r() * 2.6, 0.62);
    else if (luck < 0.78) at("puddle", x, y, 3 + r() * 3, 0.7);
    else at("ruts", x, y, 5 + r() * 2.5, 0.6);
  }
  for (let i = 0; i + 1 < map.trees.length && spots.length < count * 1.4; i += 2) {
    const [x, y] = [map.trees[i] as number, map.trees[i + 1] as number];
    if (r() < 0.3) at("leaves", x + (r() - 0.5) * 300, y + (r() - 0.5) * 300, 1.7 + r() * 0.9, 0.85);
  }
  return spots;
}

/** Flat pictures on the ground: mud and puddles of the city, and what the battle leaves behind. */
export class Traces {
  readonly mesh: InstancedMesh;
  private art: Texture;
  private look: InstancedBufferAttribute;
  private place = new Matrix4();
  /** New ones, by their number in the mesh: how long they have been there. */
  private young = new Map<number, { age: number; strength: number }>();
  private still: number;
  private next = 0;
  /** Fallen leaves and litter are painted for an eye high over the field: next to a man they are as large as a dog. */
  private far = { value: 1 };

  constructor(map: FieldMap, grid: FieldGrid, plain: boolean) {
    const old = before(map, grid, plain ? 90 : 190);
    this.still = old.length;
    const shape = new PlaneGeometry(1, 1);
    this.look = new InstancedBufferAttribute(new Float32Array((old.length + fresh) * 2), 2);
    this.look.setUsage(DynamicDrawUsage);
    shape.setAttribute("aLook", this.look);
    this.art = new TextureLoader().load(painted);
    this.art.colorSpace = SRGBColorSpace;
    this.art.anisotropy = 4;
    const material = new MeshLambertMaterial({
      map: this.art,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uFar = this.far;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute vec2 aLook; varying float vStrength; uniform float uFar;",
        )
        .replace(
          "#include <uv_vertex>",
          `#include <uv_vertex>
          vMapUv = (vec2(mod(aLook.x, 4.0), 1.0 - floor(aLook.x / 4.0)) + uv) / vec2(4.0, 2.0);
          vStrength = aLook.y * (aLook.x > 5.5 ? uFar : 1.0);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vStrength;")
        .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.a *= vStrength;");
    };
    this.mesh = new InstancedMesh(shape, material, old.length + fresh);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    old.forEach((spot, i) => void this.put(i, spot));
    this.mesh.count = old.length;
  }

  private put(i: number, { kind, x, z, size, strength }: Spot): void {
    const choice = pictures[kind];
    const turn = new Quaternion().setFromAxisAngle(up, Math.random() * 6.28).multiply(flat);
    // Each a hair above the one before: they lie on one another without a flicker.
    this.place.compose(new Vector3(x, 0.02 + (i % 40) * 0.0004, z), turn, new Vector3(size, size, 1));
    this.mesh.setMatrixAt(i, this.place);
    this.look.setXY(i, choice[Math.floor(Math.random() * choice.length)] as number, strength);
  }

  /** The battle has left something here. */
  leave(kind: TraceKind, x: number, z: number, size: number, strength = 0.9): void {
    const i = this.still + (this.next++ % fresh);
    this.put(i, { kind, x, z, size, strength: 0 });
    this.young.set(i, { age: 0, strength });
    this.mesh.count = Math.min(this.still + fresh, Math.max(this.mesh.count, i + 1));
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** The eye comes down among people, or goes up again. */
  near(yes: boolean): void {
    this.far.value = yes ? 0 : 1;
  }

  update(dt: number): void {
    if (this.young.size === 0) return;
    for (const [i, one] of this.young) {
      one.age += dt;
      const share = Math.min(1, one.age / comes);
      this.look.setY(i, one.strength * share);
      if (share === 1) this.young.delete(i);
    }
    this.look.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshLambertMaterial).dispose();
    this.mesh.dispose();
    this.art.dispose();
    this.mesh.removeFromParent();
  }
}
