import {
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  type IUniform,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
} from "three";

/** Cloth on a pole: waves run from the pole to the end. */
export class Flags {
  readonly mesh: Mesh;
  private time: IUniform<number> = { value: 0 };
  private geometry = new InstancedBufferGeometry();
  private material = new MeshStandardMaterial({ side: DoubleSide, roughness: 0.9 });

  constructor() {
    const cloth = new PlaneGeometry(1, 0.62, 12, 4).translate(0.5, -0.31, 0);
    this.geometry.index = cloth.index;
    for (const name of ["position", "normal", "uv"]) this.geometry.setAttribute(name, cloth.getAttribute(name));
    this.geometry.instanceCount = 0;
    this.material.onBeforeCompile = (s) => {
      s.uniforms.uTime = this.time;
      s.vertexShader = s.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          uniform float uTime;
          attribute vec4 aAt; attribute vec3 aCloth; attribute vec3 aEdge;
          varying vec2 vFlag; varying vec3 vCloth; varying vec3 vEdge;`,
        )
        .replace(
          "#include <beginnormal_vertex>",
          /* glsl */ `
          float seed = aAt.x * 1.3 + aAt.z;
          float along = position.x;
          float phase = along * 7.0 - uTime * 5.2 + seed;
          float bend = cos(phase) * 0.75 * along;
          vec3 objectNormal = normalize(vec3(-bend, 0.12, 1.0));`,
        )
        .replace(
          "#include <begin_vertex>",
          /* glsl */ `
          vFlag = uv; vCloth = aCloth; vEdge = aEdge;
          vec3 transformed = position;
          transformed.z += (sin(phase) * 0.12 + sin(along * 13.0 + position.y * 4.0 - uTime * 7.7) * 0.03) * along;
          transformed.y -= along * along * (0.16 + 0.05 * sin(uTime * 0.9 + seed));
          transformed.x *= 0.96;
          // The same wind for all of them, a little uneven.
          float wind = -0.45 + 0.16 * sin(uTime * 0.37 + seed * 0.2);
          float c = cos(wind), sn = sin(wind);
          transformed = vec3(c * transformed.x + sn * transformed.z, transformed.y, c * transformed.z - sn * transformed.x);
          transformed = transformed * aAt.w * 2.7 + aAt.xyz;`,
        )
        .replace(
          "#include <defaultnormal_vertex>",
          "objectNormal = vec3(cos(-0.45) * objectNormal.x + sin(-0.45) * objectNormal.z, objectNormal.y, cos(-0.45) * objectNormal.z - sin(-0.45) * objectNormal.x);\n#include <defaultnormal_vertex>",
        );
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vFlag; varying vec3 vCloth; varying vec3 vEdge;")
        .replace(
          "#include <color_fragment>",
          /* glsl */ `
          // A swallow tail, a border and a sign.
          if (vFlag.x > 0.76 + abs(vFlag.y - 0.5) * 0.48) discard;
          float border = step(vFlag.y, 0.09) + step(0.91, vFlag.y) + step(vFlag.x, 0.04);
          vec2 q = vec2((vFlag.x - 0.36) * 1.6, vFlag.y - 0.5);
          float rhomb = 1.0 - smoothstep(0.015, 0.035, abs(abs(q.x) + abs(q.y) - 0.23));
          float heart = 1.0 - smoothstep(0.05, 0.07, abs(q.x) + abs(q.y));
          diffuseColor.rgb = mix(vCloth, vEdge, clamp(border + rhomb + heart, 0.0, 1.0));`,
        );
    };
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
  }

  set(list: ReadonlyArray<{ x: number; y: number; z: number; big: number; color: string; edge: string }>): void {
    const [at, cloth, edge] = [4, 3, 3].map((n) => new Float32Array(list.length * n)) as [
      Float32Array,
      Float32Array,
      Float32Array,
    ];
    const c = new Color();
    list.forEach((f, i) => {
      at.set([f.x, f.y, f.z, f.big], i * 4);
      c.set(f.color).toArray(cloth, i * 3);
      c.set(f.edge).toArray(edge, i * 3);
    });
    this.geometry.dispose();
    this.geometry.setAttribute("aAt", new InstancedBufferAttribute(at, 4));
    this.geometry.setAttribute("aCloth", new InstancedBufferAttribute(cloth, 3));
    this.geometry.setAttribute("aEdge", new InstancedBufferAttribute(edge, 3));
    this.geometry.instanceCount = list.length;
    this.mesh.visible = list.length > 0;
  }

  update(seconds: number): void {
    this.time.value = seconds;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
