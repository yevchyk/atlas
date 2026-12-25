import {
  CanvasTexture,
  Color,
  DataTexture,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  type Matrix4,
  Mesh,
  NormalBlending,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  UniformsLib,
  UniformsUtils,
} from "three";
import painted from "./art/puffs.webp";

export type PuffKind =
  | "dust"
  | "clod"
  | "smoke"
  | "hearth"
  | "powder"
  | "fire"
  | "flame"
  | "meteor"
  | "blast"
  | "spark"
  | "ember"
  | "magic"
  | "blood"
  | "heal"
  | "splinter"
  | "wisp"
  | "fog";

/** Pictures of `art/puffs.webp`, four in a row: eight flames, four clouds of smoke, then one of each. */
interface Painted {
  cell: number;
  many: number;
  /** Goes through its pictures, so many a second: a flame never stands still. */
  plays?: number;
  /** Stands upright on the ground. */
  stands?: boolean;
  /** Flies head first. */
  flies?: boolean;
}

interface PuffLook {
  color: string;
  color2: string;
  /** Metres at the start and at the end, seconds, highest opacity. */
  from: number;
  to: number;
  life: number;
  alpha: number;
  rise: number;
  drag: number;
  /** 1 shines and ignores the light. */
  glow: number;
  /** Without a picture it is a soft blot; so is everything until the pictures have come. */
  art?: Painted;
}

const looks: Record<PuffKind, PuffLook> = {
  /** Under feet and hooves. */
  dust: {
    color: "#a99f8c",
    color2: "#bdb6a6",
    from: 0.4,
    to: 1.7,
    life: 1.4,
    alpha: 0.16,
    rise: 0.35,
    drag: 1.5,
    glow: 0,
    art: { cell: 15, many: 1, stands: true },
  },
  /** Earth thrown up by a blow. */
  clod: {
    color: "#a08f74",
    color2: "#b9ab91",
    from: 0.7,
    to: 2.6,
    life: 1.5,
    alpha: 0.22,
    rise: 0.5,
    drag: 1.5,
    glow: 0,
  },
  smoke: {
    color: "#c9c4bd",
    color2: "#ffffff",
    from: 1,
    to: 4.8,
    life: 3.1,
    alpha: 0.34,
    rise: 1.9,
    drag: 0.6,
    glow: 0,
    art: { cell: 8, many: 4 },
  },
  /** Smoke of a chimney: pale and slow. */
  hearth: {
    color: "#8f8c86",
    color2: "#c3c2bd",
    from: 0.45,
    to: 3.4,
    life: 5.2,
    alpha: 0.2,
    rise: 0.42,
    drag: 0.35,
    glow: 0,
  },
  powder: {
    color: "#d6d2ca",
    color2: "#b3afa8",
    from: 0.35,
    to: 2.2,
    life: 1.8,
    alpha: 0.6,
    rise: 0.5,
    drag: 2.6,
    glow: 0,
    art: { cell: 14, many: 1 },
  },
  fire: {
    color: "#ffd27a",
    color2: "#d2451a",
    from: 1.1,
    to: 0.3,
    life: 0.75,
    alpha: 0.9,
    rise: 3,
    drag: 0.4,
    glow: 1,
  },
  /** Burns where it stands. */
  flame: {
    color: "#ffffff",
    color2: "#ffd9b0",
    from: 0.8,
    to: 1.25,
    life: 1.3,
    alpha: 0.95,
    rise: 0,
    drag: 0,
    glow: 0.35,
    art: { cell: 0, many: 8, plays: 9, stands: true },
  },
  /** A burning stone out of the sky. */
  meteor: {
    color: "#ffffff",
    color2: "#ffffff",
    from: 2.1,
    to: 2.1,
    life: 0.65,
    alpha: 1,
    rise: 0,
    drag: 0,
    glow: 0.35,
    art: { cell: 12, many: 1, flies: true },
  },
  /** Where it has hit the ground. */
  blast: {
    color: "#ffffff",
    color2: "#d8c2ac",
    from: 0.9,
    to: 2.1,
    life: 0.5,
    alpha: 1,
    rise: 0,
    drag: 0,
    glow: 0.25,
    art: { cell: 13, many: 1, stands: true },
  },
  spark: {
    color: "#ffe2a4",
    color2: "#ff9a3c",
    from: 0.16,
    to: 0.04,
    life: 0.45,
    alpha: 1,
    rise: -5,
    drag: 0.2,
    glow: 1,
  },
  /** Rises from a squad that strikes with zeal. */
  ember: {
    color: "#ffb545",
    color2: "#ff5a14",
    from: 0.26,
    to: 0.05,
    life: 1.1,
    alpha: 1,
    rise: 2.4,
    drag: 0.4,
    glow: 1,
  },
  magic: {
    color: "#c8fff0",
    color2: "#3fb7a0",
    from: 0.75,
    to: 0.12,
    life: 0.7,
    alpha: 0.8,
    rise: 0.8,
    drag: 1,
    glow: 1,
  },
  blood: {
    color: "#6b1d18",
    color2: "#4a1512",
    from: 0.16,
    to: 0.34,
    life: 0.5,
    alpha: 0.6,
    rise: -6,
    drag: 0.5,
    glow: 0,
  },
  heal: {
    color: "#dff7a8",
    color2: "#7fbf5a",
    from: 0.3,
    to: 0.06,
    life: 1.3,
    alpha: 0.85,
    rise: 1.5,
    drag: 0.5,
    glow: 1,
  },
  splinter: {
    color: "#7a5b3e",
    color2: "#5b4430",
    from: 0.22,
    to: 0.16,
    life: 0.9,
    alpha: 1,
    rise: -9,
    drag: 0.1,
    glow: 0,
  },
  /** The tail of a flying charm. */
  wisp: {
    color: "#d6fff2",
    color2: "#3fb7a0",
    from: 0.5,
    to: 0.1,
    life: 0.32,
    alpha: 0.9,
    rise: 0,
    drag: 1,
    glow: 1,
  },
  fog: { color: "#c3c6c2", color2: "#b4b8b5", from: 7, to: 13, life: 5, alpha: 0.24, rise: 0.12, drag: 0.4, glow: 0 },
};

interface Puff {
  look: PuffLook;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  spin: number;
  /** Which picture of its kind it began with. */
  first: number;
}

const stride = 12;

function softDisc(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const c = canvas.getContext("2d");
  if (c) {
    // A few overlapping blots look like a cloud, one circle looks like a circle.
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      const far = i === 0 ? 0 : 15 + (i % 3) * 5;
      const [x, y, r] = [64 + Math.cos(a) * far, 64 + Math.sin(a) * far, 34 - (i % 4) * 3];
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, "rgba(255,255,255,0.34)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
    }
  }
  return new CanvasTexture(canvas);
}

/** Dust, smoke, fire, sparks: pictures that always look at the camera. */
export class Puffs {
  readonly mesh: Mesh;
  private list: Puff[] = [];
  private data: Float32Array;
  private buffer: InstancedInterleavedBuffer;
  private geometry = new InstancedBufferGeometry();
  private material: ShaderMaterial;
  private picture = softDisc();
  private art: Texture;
  private a = new Color();
  private b = new Color();

  constructor(private readonly capacity: number) {
    const g = this.geometry;
    g.setAttribute("position", new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.data = new Float32Array(capacity * stride);
    this.buffer = new InstancedInterleavedBuffer(this.data, stride);
    this.buffer.setUsage(DynamicDrawUsage);
    g.setAttribute("iPlace", new InterleavedBufferAttribute(this.buffer, 4, 0));
    g.setAttribute("iColor", new InterleavedBufferAttribute(this.buffer, 4, 4));
    g.setAttribute("iMore", new InterleavedBufferAttribute(this.buffer, 4, 8));
    this.material = new ShaderMaterial({
      uniforms: UniformsUtils.merge([
        UniformsLib.fog,
        { uMap: { value: null }, uArt: { value: null }, uPainted: { value: 0 }, uTint: { value: new Color(1, 1, 1) } },
      ]),
      transparent: true,
      depthWrite: false,
      fog: true,
      blending: NormalBlending,
      premultipliedAlpha: true,
      // iMore: turn, glow, picture (its fraction leads on to the next one; below zero a blot), 1 for those who stand.
      vertexShader: /* glsl */ `
        attribute vec4 iPlace; attribute vec4 iColor; attribute vec4 iMore;
        varying vec2 vUv; varying vec4 vColor; varying float vGlow; varying float vCell;
        #include <fog_pars_vertex>
        void main() {
          float c = cos(iMore.x), s = sin(iMore.x);
          vec2 p = mat2(c, s, -s, c) * position.xy;
          vUv = position.xy * 0.5 + 0.5; vColor = iColor; vGlow = iMore.y; vCell = iMore.z;
          vec4 mvPosition = viewMatrix * vec4(iPlace.xyz, 1.0);
          mvPosition.xy += (p + vec2(0.0, iMore.w)) * iPlace.w;
          // A step towards the eye: the ground must not cut a cloud in two.
          mvPosition.z += iPlace.w * 0.6;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; uniform sampler2D uArt; uniform float uPainted; uniform vec3 uTint;
        varying vec2 vUv; varying vec4 vColor; varying float vGlow; varying float vCell;
        #include <fog_pars_fragment>
        vec4 cut(float cell) {
          vec4 t = texture2D(uArt, (vec2(mod(cell, 4.0), 3.0 - floor(cell / 4.0)) + vUv) / 4.0);
          return vec4(t.rgb * t.a, t.a);
        }
        void main() {
          float cell = max(0.0, vCell), now = floor(cell + 0.001);
          vec4 blot = vec4(texture2D(uMap, vUv).a);
          vec4 picture = mix(cut(now), cut(now == 7.0 ? 0.0 : now + 1.0), clamp(cell - now, 0.0, 1.0));
          vec4 look = mix(blot, picture, step(0.0, vCell) * uPainted);
          float a = look.a * vColor.a;
          vec3 body = look.rgb / max(look.a, 0.001) * vColor.rgb;
          gl_FragColor = vec4(body * mix(uTint, vec3(1.0), vGlow) * (1.0 + vGlow * 1.4), 1.0);
          #include <fog_fragment>
          // Shining things add their light, the rest covers what is behind.
          gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vGlow * 0.75));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const u = this.material.uniforms as Record<"uMap" | "uArt" | "uPainted", { value: unknown }>;
    u.uMap.value = this.picture;
    u.uArt.value = new DataTexture(new Uint8Array(4), 1, 1);
    this.art = new TextureLoader().load(painted, (texture) => {
      u.uArt.value = texture;
      u.uPainted.value = 1;
    });
    this.art.colorSpace = SRGBColorSpace;
    this.mesh = new Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /** The light of the hour on dust and smoke; fire shines by itself. */
  tint(color: string): void {
    (this.material.uniforms.uTint as { value: Color }).value.set(color);
  }

  add(
    kind: PuffKind,
    x: number,
    y: number,
    z: number,
    push: readonly [number, number, number] = [0, 0, 0],
    scale = 1,
  ): void {
    if (this.list.length >= this.capacity) this.list.shift();
    const look = looks[kind];
    const steady = look.art?.flies === true;
    this.list.push({
      look,
      x,
      y,
      z,
      vx: push[0],
      vy: push[1],
      vz: push[2],
      age: 0,
      life: steady ? look.life : look.life * (0.75 + Math.random() * 0.5),
      size: scale * (0.8 + Math.random() * 0.4),
      spin: look.art?.stands ? (Math.random() - 0.5) * 0.3 : Math.random() * 6.28,
      first: Math.random() * (look.art?.many ?? 1),
    });
  }

  burst(kind: PuffKind, n: number, x: number, y: number, z: number, speed: number, scale = 1): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28;
      const s = speed * (0.3 + Math.random() * 0.7);
      this.add(kind, x, y, z, [Math.cos(a) * s, s * (0.25 + Math.random() * 0.8), Math.sin(a) * s], scale);
    }
  }

  /** `eye` is the view of the camera: those who fly head first are turned by it. */
  update(dt: number, eye?: Matrix4): void {
    let n = 0;
    const alive: Puff[] = [];
    const e = eye?.elements;
    for (const p of this.list) {
      p.age += dt;
      if (p.age >= p.life) continue;
      alive.push(p);
      const { look } = p;
      const { art } = look;
      const slow = Math.exp(-look.drag * dt);
      p.vx *= slow;
      p.vz *= slow;
      p.vy = p.vy * slow + look.rise * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.05, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const t = p.age / p.life;
      const c = this.a.set(look.color).lerp(this.b.set(look.color2), t);
      const i = n++ * stride;
      const d = this.data;
      d[i] = p.x;
      d[i + 1] = p.y;
      d[i + 2] = p.z;
      d[i + 3] = (look.from + (look.to - look.from) * Math.sqrt(t)) * p.size;
      d[i + 4] = c.r;
      d[i + 5] = c.g;
      d[i + 6] = c.b;
      d[i + 7] = art?.flies ? look.alpha : Math.min(1, look.alpha * Math.min(1, t * 8) * (1 - t) ** 0.8 * 1.6);
      let turn = art?.stands ? p.spin : p.spin + p.age * 0.3;
      if (art?.flies && e) {
        const right = p.vx * (e[0] as number) + p.vy * (e[4] as number) + p.vz * (e[8] as number);
        const up = p.vx * (e[1] as number) + p.vy * (e[5] as number) + p.vz * (e[9] as number);
        turn = Math.atan2(right, -up);
      }
      d[i + 8] = turn;
      d[i + 9] = look.glow;
      d[i + 10] = art ? art.cell + (art.plays ? (p.first + p.age * art.plays) % art.many : Math.floor(p.first)) : -1;
      d[i + 11] = art?.stands ? 1 : 0;
    }
    this.list = alive;
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.picture.dispose();
    this.art.dispose();
    this.mesh.removeFromParent();
  }
}
