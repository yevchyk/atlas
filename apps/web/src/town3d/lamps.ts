import {
  AdditiveBlending,
  CanvasTexture,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  type IUniform,
  LinearFilter,
  Mesh,
  NoColorSpace,
  PlaneGeometry,
  ShaderMaterial,
  type Texture,
} from "three";

export interface Lamp {
  x: number;
  y: number;
  z: number;
  big: number;
}

/** Side of the lit square, metres. */
const side = 176;
const pixels = 512;
/** Heights are written as a share of this many metres. */
const top = 64;

export const lampHead = /* glsl */ `
uniform sampler2D uLampMap;
uniform float uLampPower;
`;

/** Adds the light of all lanterns to a surface. `place` is the name of its position in the world. */
export const lampColor = (place: string) => /* glsl */ `
if (uLampPower > 0.0) {
  vec4 lamp = texture2D(uLampMap, ${place}.xz / ${side.toFixed(1)} + 0.5);
  float lampHigh = lamp.g / max(lamp.r, 0.004) * ${top.toFixed(1)};
  float lampFar = abs(${place}.y - lampHigh);
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.56, 0.23) * lamp.r * uLampPower / (1.0 + lampFar * lampFar * 0.09);
}
`;

/**
 * The light of lanterns, fires and braziers. Dozens of real lamps are too much for a phone, and nothing here
 * moves: so all of them are painted once on a map seen from above, and every wall and every stone looks there
 * how much warm light falls on it.
 */
export class LampLight {
  readonly map: IUniform<Texture>;
  readonly power: IUniform<number> = { value: 0 };
  readonly glows: Mesh;
  private canvas = document.createElement("canvas");
  private strength = 0;
  private material: ShaderMaterial;
  private geometry = new InstancedBufferGeometry();

  /** `lamps` is how bright the hour wants its windows. */
  constructor(lamps: number) {
    this.canvas.width = this.canvas.height = pixels;
    const t = new CanvasTexture(this.canvas);
    t.flipY = false;
    t.colorSpace = NoColorSpace;
    t.generateMipmaps = false;
    t.minFilter = LinearFilter;
    this.map = { value: t };
    const plane = new PlaneGeometry(1, 1);
    this.geometry.index = plane.index;
    this.geometry.setAttribute("position", plane.getAttribute("position"));
    this.geometry.instanceCount = 0;
    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uPower: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec4 aLamp;
        uniform float uTime;
        varying vec2 vAt;
        varying float vLight;
        void main() {
          vAt = position.xy * 2.0;
          float seed = aLamp.x * 3.1 + aLamp.z * 7.7;
          vLight = 0.86 + 0.1 * sin(uTime * 7.0 + seed) * sin(uTime * 3.1 + seed * 2.0) + 0.04 * sin(uTime * 19.0 + seed);
          vec4 at = viewMatrix * vec4(aLamp.xyz, 1.0);
          // Towards the eye, so that the lantern does not cut its own halo.
          at.xyz *= 1.0 - 0.5 / max(1.0, -at.z);
          at.xy += position.xy * aLamp.w * 2.6;
          gl_Position = projectionMatrix * at;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uPower;
        varying vec2 vAt;
        varying float vLight;
        void main() {
          float d = length(vAt);
          float halo = pow(max(0.0, 1.0 - d), 2.4) * 0.5 + pow(max(0.0, 1.0 - d * 3.2), 2.0) * 0.9;
          gl_FragColor = vec4(vec3(1.0, 0.6, 0.26) * halo * vLight * uPower, 1.0);
        }`,
    });
    this.glows = new Mesh(this.geometry, this.material);
    this.glows.frustumCulled = false;
    this.glows.renderOrder = 6;
    this.relight(lamps);
  }

  /** Another hour. The map has to be painted again with `set`. */
  relight(lamps: number): void {
    this.strength = lamps <= 0.5 ? 0 : lamps * 1.9;
    this.power.value = this.strength;
    (this.material.uniforms.uPower as IUniform<number>).value = Math.min(1, 0.1 + lamps * 0.38);
  }

  /** Paints the map anew: something was built. */
  set(list: readonly Lamp[]): void {
    const at = new Float32Array(list.length * 4);
    list.forEach((l, i) => {
      at.set([l.x, l.y, l.z, l.big], i * 4);
    });
    // A new length needs a new buffer on the graphics card.
    this.geometry.dispose();
    this.geometry.setAttribute("aLamp", new InstancedBufferAttribute(at, 4));
    this.geometry.instanceCount = list.length;
    const c = this.canvas.getContext("2d");
    if (!c || this.strength === 0) return;
    c.globalCompositeOperation = "source-over";
    c.fillStyle = "#000";
    c.fillRect(0, 0, pixels, pixels);
    c.globalCompositeOperation = "lighter";
    const k = pixels / side;
    for (const l of list) {
      const [x, z, r] = [(l.x + side / 2) * k, (l.z + side / 2) * k, (3.4 + l.big * 2.2) * k];
      const light = 150 + Math.min(105, l.big * 30);
      const g = c.createRadialGradient(x, z, 0, x, z, r);
      for (const [stop, share] of [
        [0, 1],
        [0.18, 0.72],
        [0.42, 0.3],
        [0.7, 0.09],
        [1, 0],
      ] as const) {
        const v = light * share;
        g.addColorStop(stop, `rgb(${Math.round(v)},${Math.round((v * Math.max(0, l.y)) / top)},0)`);
      }
      c.fillStyle = g;
      c.fillRect(x - r, z - r, r * 2, r * 2);
    }
    this.map.value.needsUpdate = true;
  }

  update(seconds: number): void {
    (this.material.uniforms.uTime as IUniform<number>).value = seconds;
    // Fire is never quite still.
    this.power.value = this.strength * (1 + 0.035 * Math.sin(seconds * 5.3) + 0.025 * Math.sin(seconds * 11.7 + 1));
  }

  dispose(): void {
    this.map.value.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.glows.removeFromParent();
  }
}
