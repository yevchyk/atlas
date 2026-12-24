import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshBasicMaterial,
  NormalBlending,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
} from "three";

export type PuffKind =
  | "dust"
  | "smoke"
  | "hearth"
  | "powder"
  | "fire"
  | "spark"
  | "magic"
  | "blood"
  | "heal"
  | "splinter"
  | "wisp"
  | "fog";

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
}

const looks: Record<PuffKind, PuffLook> = {
  dust: {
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
    color: "#4a4742",
    color2: "#8a867d",
    from: 1,
    to: 4.6,
    life: 3.4,
    alpha: 0.34,
    rise: 1.7,
    drag: 0.6,
    glow: 0,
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
    color: "#a3a099",
    color2: "#7e7d79",
    from: 0.3,
    to: 2.1,
    life: 1.7,
    alpha: 0.5,
    rise: 0.5,
    drag: 2.6,
    glow: 0,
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

/** Dust, smoke, sparks: soft pictures that always look at the camera. */
export class Puffs {
  readonly mesh: Mesh;
  private list: Puff[] = [];
  private data: Float32Array;
  private buffer: InstancedInterleavedBuffer;
  private geometry = new InstancedBufferGeometry();
  private material: ShaderMaterial;
  private picture = softDisc();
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
    g.setAttribute("iMore", new InterleavedBufferAttribute(this.buffer, 2, 8));
    this.material = new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uMap: { value: null }, uTint: { value: new Color(1, 1, 1) } }]),
      transparent: true,
      depthWrite: false,
      fog: true,
      blending: NormalBlending,
      premultipliedAlpha: true,
      vertexShader: /* glsl */ `
        attribute vec4 iPlace; attribute vec4 iColor; attribute vec2 iMore;
        varying vec2 vUv; varying vec4 vColor; varying float vGlow;
        #include <fog_pars_vertex>
        void main() {
          float c = cos(iMore.x), s = sin(iMore.x);
          vec2 p = mat2(c, s, -s, c) * position.xy;
          vUv = position.xy * 0.5 + 0.5; vColor = iColor; vGlow = iMore.y;
          vec4 mvPosition = viewMatrix * vec4(iPlace.xyz, 1.0);
          mvPosition.xy += p * iPlace.w;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; uniform vec3 uTint;
        varying vec2 vUv; varying vec4 vColor; varying float vGlow;
        #include <fog_pars_fragment>
        void main() {
          float a = texture2D(uMap, vUv).a * vColor.a;
          gl_FragColor = vec4(vColor.rgb * mix(uTint, vec3(1.0), vGlow) * (1.0 + vGlow * 1.4), 1.0);
          #include <fog_fragment>
          // Shining things add their light, the rest covers what is behind.
          gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vGlow * 0.75));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    (this.material.uniforms.uMap as { value: unknown }).value = this.picture;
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
    this.list.push({
      look,
      x,
      y,
      z,
      vx: push[0],
      vy: push[1],
      vz: push[2],
      age: 0,
      life: look.life * (0.75 + Math.random() * 0.5),
      size: scale * (0.8 + Math.random() * 0.4),
      spin: Math.random() * 6.28,
    });
  }

  burst(kind: PuffKind, n: number, x: number, y: number, z: number, speed: number, scale = 1): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28;
      const s = speed * (0.3 + Math.random() * 0.7);
      this.add(kind, x, y, z, [Math.cos(a) * s, s * (0.25 + Math.random() * 0.8), Math.sin(a) * s], scale);
    }
  }

  update(dt: number): void {
    let n = 0;
    const alive: Puff[] = [];
    for (const p of this.list) {
      p.age += dt;
      if (p.age >= p.life) continue;
      alive.push(p);
      const { look } = p;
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
      d[i + 7] = look.alpha * Math.min(1, t * 8) * (1 - t) ** 0.8 * 1.6;
      d[i + 8] = p.spin + p.age * 0.3;
      d[i + 9] = look.glow;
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
    this.mesh.removeFromParent();
  }
}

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
