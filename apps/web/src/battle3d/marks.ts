import {
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  type IUniform,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from "three";

const head = /* glsl */ `
#include <common>
varying vec2 vAt;
varying vec2 vHalf;
void main() {
  vHalf = vec2(length(modelMatrix[0].xyz), length(modelMatrix[2].xyz)) * 0.5;
  vAt = position.xz * 2.0 * vHalf;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}`;

/** Four corners on the ground around a squad, with a notch that shows where it looks; a zone has a whole line. */
function frameMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    uniforms: {
      uColor: { value: new Color("#ffffff") },
      uFill: { value: 0.1 },
      uLine: { value: 0.9 },
      uWide: { value: 0.16 },
      uWhole: { value: 0 },
    },
    vertexShader: head,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uFill; uniform float uLine; uniform float uWide; uniform float uWhole;
      varying vec2 vAt; varying vec2 vHalf;
      void main() {
        vec2 half_ = vHalf - vec2(1.5);
        vec2 q = abs(vAt) - half_ + 1.2;
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 1.2;
        // The pointer in front.
        vec2 p = vec2(abs(vAt.x), -vAt.y - half_.y);
        float tip = max(p.x - 1.15 + p.y, -p.y);
        d = min(d, tip);
        float wide = max(uWide, fwidth(d) * 1.1);
        float line = 1.0 - smoothstep(wide * 0.6, wide * 1.3, abs(d));
        // How far along its side a point of the line is from the corner.
        vec2 in_ = half_ - abs(vAt);
        float along = max(in_.x, in_.y);
        float reach = min(min(half_.x, half_.y) * 0.62, 3.4);
        float corner = 1.0 - smoothstep(reach, reach + 0.5, along);
        line *= max(uWhole, max(corner, step(tip, d) * step(d, tip) * step(p.y, 2.4) * step(p.x, 1.6)));
        float fill = (1.0 - smoothstep(-0.05, 0.05, d)) * uFill * (0.45 + 0.55 * smoothstep(-3.0, 0.0, d));
        float a = max(line * uLine, fill);
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
  });
}

export class Frame {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  constructor() {
    this.mesh = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), frameMaterial());
    this.mesh.position.y = 0.07;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }
  show(
    x: number,
    z: number,
    angle: number,
    wide: number,
    deep: number,
    color: string,
    fill: number,
    line: number,
    thick = 0.16,
    whole = false,
  ): void {
    const { mesh } = this;
    mesh.visible = true;
    mesh.position.x = x;
    mesh.position.z = z;
    mesh.rotation.y = -angle;
    mesh.scale.set(wide * 2 + 3, 1, deep * 2 + 3);
    const u = mesh.material.uniforms as Record<"uColor" | "uFill" | "uLine" | "uWide" | "uWhole", IUniform>;
    (u.uColor.value as Color).set(color);
    u.uFill.value = fill;
    u.uLine.value = line;
    u.uWide.value = thick;
    u.uWhole.value = whole ? 1 : 0;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
  }
}

export interface Way {
  points: ReadonlyArray<readonly [number, number]>;
  color: string;
  /** Dashes run along a march; a blow is a solid line. */
  dashed: boolean;
  arrow: boolean;
}

/** Ribbons on the ground: where squads go and whom they are after. */
export class Ways {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private geometry = new BufferGeometry();
  private color = new Color();

  constructor() {
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec4 aLine; attribute vec3 aTint;
        varying vec4 vLine; varying vec3 vTint;
        void main() { vLine = aLine; vTint = aTint; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; varying vec4 vLine; varying vec3 vTint;
        void main() {
          float edge = 1.0 - smoothstep(0.55, 1.0, abs(vLine.x));
          float dash = vLine.z > 0.5 ? smoothstep(0.42, 0.5, abs(fract(vLine.y * 0.36 - uTime * 0.7) - 0.5) * 2.0) : 1.0;
          float a = edge * dash * vLine.w;
          if (a < 0.02) discard;
          gl_FragColor = vec4(vTint, a);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.position.y = 0.09;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  /** `scale` thickens the lines when the camera is far away. */
  show(ways: readonly Way[], scale: number, time: number): void {
    const position: number[] = [];
    const line: number[] = [];
    const tint: number[] = [];
    const push = (x: number, z: number, side: number, along: number, dashed: boolean, alpha: number) => {
      position.push(x, 0, z);
      line.push(side, along, dashed ? 1 : 0, alpha);
      tint.push(this.color.r, this.color.g, this.color.b);
    };
    const w = 0.2 * scale;
    for (const way of ways) {
      this.color.set(way.color);
      let along = 0;
      way.points.forEach((p, i) => {
        const q = way.points[i + 1];
        if (!q) return;
        const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (long < 0.01) return;
        const [dx, dz] = [(q[0] - p[0]) / long, (q[1] - p[1]) / long];
        const [ox, oz] = [-dz * w, dx * w];
        const last = i === way.points.length - 2 && way.arrow;
        const cut = last ? Math.min(long * 0.5, 1.5 * scale) : 0;
        const [ex, ez] = [q[0] - dx * cut, q[1] - dz * cut];
        const corner: Array<[number, number, number, number]> = [
          [p[0] - ox, p[1] - oz, -1, along],
          [p[0] + ox, p[1] + oz, 1, along],
          [ex + ox, ez + oz, 1, along + long - cut],
          [ex - ox, ez - oz, -1, along + long - cut],
        ];
        for (const k of [0, 1, 2, 0, 2, 3]) {
          const [x, z, s, a] = corner[k] as [number, number, number, number];
          push(x, z, s, a, way.dashed, 0.92);
        }
        if (last) {
          const h = w * 3.4;
          push(ex - (ox / w) * h, ez - (oz / w) * h, 0, 0, false, 0.92);
          push(ex + (ox / w) * h, ez + (oz / w) * h, 0, 0, false, 0.92);
          push(q[0], q[1], 0, 0, false, 0.92);
        }
        along += long;
      });
    }
    this.mesh.visible = position.length > 0;
    (this.mesh.material.uniforms.uTime as IUniform).value = time;
    if (!this.mesh.visible) return;
    const set = (name: string, data: number[], size: number) => {
      const old = this.geometry.getAttribute(name);
      if (old && old.array.length >= data.length) {
        (old.array as Float32Array).set(data);
        old.needsUpdate = true;
      } else {
        const room = new Float32Array(Math.ceil(data.length / 180 + 1) * 360 * 1);
        const attribute = new Float32BufferAttribute(
          room.length >= data.length ? room : new Float32Array(data.length),
          size,
        );
        (attribute.array as Float32Array).set(data);
        attribute.setUsage(DynamicDrawUsage);
        this.geometry.setAttribute(name, attribute);
      }
    };
    // Buffers of different lengths must not be mixed: grow them together.
    const count = position.length / 3;
    const have = this.geometry.getAttribute("position")?.count ?? 0;
    if (have < count) this.geometry.dispose();
    set("position", position, 3);
    set("aLine", line, 4);
    set("aTint", tint, 3);
    this.geometry.setDrawRange(0, count);
  }

  dispose(): void {
    this.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
  }
}

/** Standards of the squads: a pole and a cloth that waves in the wind. */
export class Standards {
  readonly group = new Group();
  private time: IUniform<number> = { value: 0 };
  private flags = new Map<string, Group>();
  private pole = new BufferGeometry();
  private cloth = new PlaneGeometry(1.5, 1.05, 10, 4).translate(0.75, 0, 0);
  private wood: ShaderMaterial;
  private made: ShaderMaterial[] = [];

  constructor() {
    const h = 4.6;
    const r = 0.045;
    this.pole.setAttribute(
      "position",
      new Float32BufferAttribute([-r, 0, 0, r, 0, 0, r, h, 0, -r, h, 0, 0, 0, -r, 0, 0, r, 0, h, r, 0, h, -r], 3),
    );
    this.pole.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    this.wood = new ShaderMaterial({
      side: DoubleSide,
      vertexShader: "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "void main() { gl_FragColor = vec4(0.09, 0.06, 0.04, 1.0);\n#include <colorspace_fragment>\n}",
    });
  }

  private make(color: string, edge: string): Group {
    const material = new ShaderMaterial({
      side: DoubleSide,
      uniforms: { uTime: this.time, uColor: { value: new Color(color) }, uEdge: { value: new Color(edge) } },
      vertexShader: /* glsl */ `
        uniform float uTime; varying vec2 vUv; varying float vLight;
        void main() {
          vUv = uv;
          vec3 p = position;
          float seed = modelMatrix[3][0] + modelMatrix[3][2];
          float wave = sin(p.x * 3.4 - uTime * 5.0 + seed) * 0.13 * uv.x + sin(p.x * 6.0 + p.y * 2.0 - uTime * 7.3) * 0.045 * uv.x;
          p.z += wave;
          p.y -= uv.x * uv.x * 0.18;
          vLight = 0.78 + cos(p.x * 3.4 - uTime * 5.0 + seed) * 0.26 * uv.x;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform vec3 uEdge; varying vec2 vUv; varying float vLight;
        void main() {
          // A swallow tail and a border.
          if (vUv.x > 0.72 + abs(vUv.y - 0.5) * 0.56) discard;
          float border = step(vUv.y, 0.1) + step(0.9, vUv.y) + step(vUv.x, 0.05);
          vec2 q = vec2((vUv.x - 0.36) * 1.45, vUv.y - 0.5);
          float sign_ = 1.0 - smoothstep(0.015, 0.03, abs(abs(q.x) + abs(q.y) - 0.2));
          float dot_ = 1.0 - smoothstep(0.05, 0.065, abs(q.x) + abs(q.y));
          vec3 c = mix(uColor, uEdge, clamp(border + sign_ + dot_, 0.0, 1.0));
          gl_FragColor = vec4(c * vLight, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.made.push(material);
    const flag = new Group();
    const cloth = new Mesh(this.cloth, material);
    cloth.position.y = 4;
    flag.add(new Mesh(this.pole, this.wood), cloth);
    this.group.add(flag);
    return flag;
  }

  begin(time: number): void {
    this.time.value = time;
    for (const f of this.flags.values()) f.visible = false;
  }

  show(id: string, x: number, y: number, z: number, turn: number, color: string, edge: string, scale: number): void {
    let flag = this.flags.get(id);
    if (!flag) {
      flag = this.make(color, edge);
      this.flags.set(id, flag);
    }
    flag.visible = true;
    flag.position.set(x, y, z);
    flag.rotation.y = turn;
    flag.scale.setScalar(scale);
  }

  dispose(): void {
    this.pole.dispose();
    this.cloth.dispose();
    this.wood.dispose();
    for (const m of this.made) m.dispose();
    this.group.removeFromParent();
  }
}
