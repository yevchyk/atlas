import {
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshBasicMaterial,
} from "three";
import type { Puffs } from "./puffs";

const stride = 12;

export type ShotKind = "arrow" | "ball" | "orb" | "bolt" | "cannonball";

interface Shot {
  kind: ShotKind;
  a: readonly [number, number, number];
  b: readonly [number, number, number];
  high: number;
  wait: number;
  t: number;
  life: number;
  land: (() => void) | undefined;
  /** Seconds since the last wisp of its tail. */
  tail: number;
}

/** A charm is a thin streak with a tail of light: as a solid body it was a white square from above. */
const TAIL_S = 0.045;

const shotLooks: Record<ShotKind, { speed: number; long: number; wide: number; arc: number; color: string }> = {
  arrow: { speed: 42, long: 1.15, wide: 0.035, arc: 0.13, color: "#3b3026" },
  bolt: { speed: 55, long: 1.5, wide: 0.05, arc: 0.06, color: "#3b3026" },
  ball: { speed: 130, long: 1.5, wide: 0.022, arc: 0, color: "#d9c79c" },
  orb: { speed: 26, long: 0.45, wide: 0.045, arc: 0.12, color: "#a8ffe6" },
  cannonball: { speed: 48, long: 0.55, wide: 0.27, arc: 0.12, color: "#1d1b1a" },
};

/** Everything that flies from one squad to another. */
export class Shots {
  readonly mesh: Mesh;
  private list: Shot[] = [];
  private data: Float32Array;
  private buffer: InstancedInterleavedBuffer;
  private geometry = new InstancedBufferGeometry();
  private material: MeshBasicMaterial;
  private paint = new Map<ShotKind, Color>();

  constructor(
    private readonly capacity: number,
    private readonly puffs?: Puffs,
  ) {
    // A thin body along z: two crossed blades are seen from every side.
    const g = this.geometry;
    const blade = new BufferGeometry();
    blade.setAttribute(
      "position",
      new Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 0, -1, 0, 0, 0, -1, -1, 0, 1, -1, 0, 1, 0, 0, -1, 0], 3),
    );
    g.setAttribute("position", blade.getAttribute("position"));
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    this.data = new Float32Array(capacity * stride);
    this.buffer = new InstancedInterleavedBuffer(this.data, stride);
    this.buffer.setUsage(DynamicDrawUsage);
    g.setAttribute("iHead", new InterleavedBufferAttribute(this.buffer, 4, 0));
    g.setAttribute("iWay", new InterleavedBufferAttribute(this.buffer, 4, 4));
    g.setAttribute("iTint", new InterleavedBufferAttribute(this.buffer, 3, 8));
    this.material = new MeshBasicMaterial({ side: 2 });
    this.material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute vec4 iHead; attribute vec4 iWay; attribute vec3 iTint; varying vec3 vTint;",
        )
        .replace(
          "#include <begin_vertex>",
          `vTint = iTint;
          vec3 fz = normalize(iWay.xyz + vec3(0.0, 1e-4, 0.0));
          vec3 fx = normalize(cross(fz, vec3(0.0, 1.0, 0.001)));
          vec3 fy = cross(fx, fz);
          // Never thinner than about a pixel, or volleys vanish from above.
          float wide = max(iHead.w, distance(cameraPosition, iHead.xyz) * 0.00085);
          vec3 transformed = iHead.xyz + (fx * position.x + fy * position.y) * wide + fz * position.z * iWay.w;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vTint;")
        .replace("#include <color_fragment>", "diffuseColor.rgb = vTint;");
    };
    this.mesh = new Mesh(g, this.material);
    this.mesh.frustumCulled = false;
  }

  add(kind: ShotKind, a: Shot["a"], b: Shot["b"], wait = 0, land?: () => void): void {
    if (this.list.length >= this.capacity) return;
    const look = shotLooks[kind];
    const far = Math.hypot(b[0] - a[0], b[2] - a[2]);
    this.list.push({
      kind,
      a,
      b,
      high: far * look.arc,
      wait,
      t: 0,
      life: Math.max(0.08, far / look.speed),
      land,
      tail: 0,
    });
  }

  update(dt: number): void {
    let n = 0;
    const alive: Shot[] = [];
    for (const s of this.list) {
      if (s.wait > 0) {
        s.wait -= dt;
        alive.push(s);
        continue;
      }
      s.t += dt / s.life;
      if (s.t >= 1) {
        s.land?.();
        continue;
      }
      alive.push(s);
      const { a, b, t, high } = s;
      const look = shotLooks[s.kind];
      let color = this.paint.get(s.kind);
      if (!color) {
        color = new Color(look.color);
        this.paint.set(s.kind, color);
      }
      const d = this.data;
      const i = n++ * stride;
      d[i] = a[0] + (b[0] - a[0]) * t;
      d[i + 1] = a[1] + (b[1] - a[1]) * t + high * 4 * t * (1 - t);
      d[i + 2] = a[2] + (b[2] - a[2]) * t;
      d[i + 3] = look.wide;
      s.tail += dt;
      if (s.kind === "orb" && s.tail >= TAIL_S) {
        s.tail = 0;
        this.puffs?.add("wisp", d[i] as number, d[i + 1] as number, d[i + 2] as number);
      }
      d[i + 4] = b[0] - a[0];
      d[i + 5] = b[1] - a[1] + high * 4 * (1 - 2 * t);
      d[i + 6] = b[2] - a[2];
      d[i + 7] = look.long;
      d[i + 8] = color.r;
      d[i + 9] = color.g;
      d[i + 10] = color.b;
    }
    this.list = alive;
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.removeFromParent();
  }
}
