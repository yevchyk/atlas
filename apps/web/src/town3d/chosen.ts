import { BufferGeometry, Color, Float32BufferAttribute, Mesh, ShaderMaterial } from "three";
import type { Plot } from "./plan";

/** Cells along one side of a mark: enough to lie on uneven ground. */
const cells = 6;
/** Half of the square the marks stand on and the length of an arm, shares of the reach of a place. */
const half = 0.74;
const arm = 0.3;
const signs = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

/** Four corners the masons have drawn on the ground around the chosen place. Paint, not light. */
export class ChosenMarks {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private show = 0;

  constructor(private readonly heightAt: (x: number, z: number) => number) {
    const geometry = new BufferGeometry();
    const at: number[] = [];
    const index: number[] = [];
    for (let c = 0; c < 4; c++) {
      const first = at.length / 2;
      for (let j = 0; j <= cells; j++) for (let i = 0; i <= cells; i++) at.push(i / cells, j / cells);
      for (let j = 0; j < cells; j++) {
        for (let i = 0; i < cells; i++) {
          const a = first + j * (cells + 1) + i;
          index.push(a, a + 1, a + cells + 1, a + 1, a + cells + 2, a + cells + 1);
        }
      }
    }
    geometry.setAttribute("at", new Float32BufferAttribute(at, 2));
    geometry.setAttribute("position", new Float32BufferAttribute(new Float32Array((at.length / 2) * 3), 3));
    geometry.setIndex(index);
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        // Seen from any side: the corners are mirrored.
        side: 2,
        uniforms: {
          uShow: { value: 0 },
          uColor: { value: new Color("#eac17f") },
          uEdge: { value: new Color("#2a1d10") },
        },
        vertexShader:
          "attribute vec2 at; varying vec2 vAt; void main() { vAt = at; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: /* glsl */ `
          uniform float uShow; uniform vec3 uColor; uniform vec3 uEdge; varying vec2 vAt;
          // How deep a point lies inside a bar that begins in the corner, less than nothing outside.
          float bar(vec2 p, float wide, float along) {
            vec2 d = min(p - 0.06, vec2(along, wide) + 0.06 - p);
            return min(d.x, d.y);
          }
          void main() {
            float grown = mix(0.2, 0.86, uShow);
            float deep = max(bar(vAt, 0.2, grown), bar(vAt.yx, 0.2, grown));
            float soft = fwidth(deep) + 0.004;
            float edge = smoothstep(-0.055 - soft, -0.055 + soft, deep);
            float paint = smoothstep(-soft, soft, deep);
            gl_FragColor = vec4(mix(uEdge, uColor, paint), mix(edge * 0.5, 0.96, paint) * uShow);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.renderOrder = 4;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Lays the marks around a place, every point of them on the ground. */
  lay({ x, z, yaw, reach }: Plot): void {
    const { at, position } = this.mesh.geometry.attributes as Record<"at" | "position", Float32BufferAttribute>;
    const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
    const each = (cells + 1) ** 2;
    for (let i = 0; i < position.count; i++) {
      const [sx, sz] = signs[Math.floor(i / each)] as (typeof signs)[number];
      // From the corner inwards.
      const px = sx * (half - at.getX(i) * arm) * reach;
      const pz = sz * (half - at.getY(i) * arm) * reach;
      const [wx, wz] = [x + px * c + pz * s, z - px * s + pz * c];
      position.setXYZ(i, wx, this.heightAt(wx, wz) + 0.16, wz);
    }
    position.needsUpdate = true;
    this.show = 0;
  }

  update(dt: number, on: boolean): void {
    this.show += ((on ? 1 : 0) - this.show) * Math.min(1, dt * 9);
    (this.mesh.material.uniforms.uShow as { value: number }).value = this.show;
    this.mesh.visible = this.show > 0.01;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
