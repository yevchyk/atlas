import type { FieldMap } from "@atlas/shared";
import {
  CanvasTexture,
  ClampToEdgeWrapping,
  DataTexture,
  type IUniform,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  RGBAFormat,
} from "three";
import { noiseField } from "./grain";
import { surface } from "./tiles";

/** Metres of the plane under the field: the edge of it is lost in the haze. */
const plane = 900;

/** Blurs one channel in place, wrapping nothing: three box passes look like a soft brush. */
function blur(data: Float32Array, n: number, reach: number): Float32Array {
  const line = new Float32Array(n);
  const pass = (start: number, step: number) => {
    let sum = 0;
    for (let i = -reach; i <= reach; i++) sum += data[start + Math.min(n - 1, Math.max(0, i)) * step] as number;
    for (let i = 0; i < n; i++) {
      line[i] = sum / (reach * 2 + 1);
      sum += data[start + Math.min(n - 1, i + reach + 1) * step] as number;
      sum -= data[start + Math.max(0, i - reach) * step] as number;
    }
    for (let i = 0; i < n; i++) data[start + i * step] = line[i] as number;
  };
  for (let k = 0; k < 2; k++) {
    for (let y = 0; y < n; y++) pass(y * n, 1);
    for (let x = 0; x < n; x++) pass(x, n);
  }
  return data;
}

function board(size: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("no 2d canvas");
  return { canvas, context };
}

function outlinePath(c: CanvasRenderingContext2D, flat: readonly number[], k: number, close = true): void {
  c.beginPath();
  for (let i = 0; i + 1 < flat.length; i += 2) c.lineTo((flat[i] as number) * k, (flat[i + 1] as number) * k);
  if (close) c.closePath();
}

/**
 * Paints what lies where. Sharp picture: red = stone paving, green = bare earth, blue = water.
 * Soft picture: red = distance into water, green = shade at the foot of houses, blue = lush grass.
 */
function paintMasks(map: FieldMap, size: number, castle: readonly (readonly [number, number, number])[]) {
  const sharp = board(size);
  const c = sharp.context;
  const k = size / map.size;
  c.fillStyle = "#000";
  c.fillRect(0, 0, size, size);
  c.lineCap = "round";
  c.lineJoin = "round";
  // Yards: earth trodden around every house. Several strokes, each narrower and barer: an edge the grass can cross.
  const soften = [1, 0.72, 0.46] as const;
  c.globalCompositeOperation = "lighten";
  soften.forEach((share, i) => {
    c.strokeStyle = c.fillStyle = `rgb(0,${70 + i * 45},0)`;
    for (const b of map.buildings) {
      outlinePath(c, b.outline, k);
      c.lineWidth = 520 * share * k;
      c.stroke();
      c.fill();
    }
  });
  // Shoulders of the roads, and paths trodden to the bare earth in the middle.
  soften.forEach((share, i) => {
    for (const s of map.streets) {
      const wide = s.kind === "path" ? s.width * 0.75 + 190 * share : s.width + 420 * share;
      outlinePath(c, s.line, k, false);
      c.strokeStyle = `rgb(0,${80 + i * 62},0)`;
      c.lineWidth = wide * k;
      c.stroke();
    }
  });
  c.globalCompositeOperation = "source-over";
  for (const [x, y, r] of castle) {
    c.fillStyle = "rgba(0,210,0,1)";
    c.beginPath();
    c.arc(x * k, y * k, r * k, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = "rgb(255,0,0)";
  // The stroke closes hairline gaps between neighbouring pieces of one square.
  c.strokeStyle = "rgb(255,0,0)";
  c.lineWidth = 60 * k;
  for (const s of map.squares) {
    outlinePath(c, s, k);
    c.fill();
    c.stroke();
  }
  for (const s of map.streets) {
    if (s.kind === "path") continue;
    outlinePath(c, s.line, k, false);
    c.strokeStyle = "rgb(255,0,0)";
    c.lineWidth = s.width * k;
    c.stroke();
  }
  c.fillStyle = "rgb(0,0,255)";
  for (const w of map.water) {
    outlinePath(c, w, k);
    c.fill();
  }

  const n = 512;
  const soft = board(n);
  const s = soft.context;
  const j = n / map.size;
  const channel = (paint: () => void, reach: number) => {
    s.fillStyle = "#000";
    s.fillRect(0, 0, n, n);
    s.fillStyle = "#fff";
    paint();
    const pixels = s.getImageData(0, 0, n, n).data;
    const values = Float32Array.from({ length: n * n }, (_, i) => pixels[i * 4] as number);
    return blur(values, n, reach);
  };
  const fill = (list: readonly (readonly number[])[]) => () => {
    for (const flat of list) {
      outlinePath(s, flat, j);
      s.fill();
    }
  };
  const depth = channel(fill(map.water), 5);
  const shade = channel(fill(map.buildings.map((b) => b.outline)), 2);
  const lush = channel(fill(map.parks), 6);
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    data[i * 4] = depth[i] as number;
    data[i * 4 + 1] = shade[i] as number;
    data[i * 4 + 2] = lush[i] as number;
    data[i * 4 + 3] = 255;
  }
  const softTexture = new DataTexture(data, n, n, RGBAFormat);
  softTexture.minFilter = LinearFilter;
  softTexture.magFilter = LinearFilter;
  softTexture.needsUpdate = true;
  const sharpTexture = new CanvasTexture(sharp.canvas);
  sharpTexture.flipY = false;
  sharpTexture.minFilter = LinearMipmapLinearFilter;
  sharpTexture.wrapS = sharpTexture.wrapT = ClampToEdgeWrapping;
  sharpTexture.anisotropy = 4;
  return { sharp: sharpTexture, soft: softTexture };
}

/** Slow noise in four independent channels: patches of colour, puddles, ripples. */
function noisePicture(): DataTexture {
  const n = 256;
  const fields = [3, 5, 7, 9].map((seed, i) => {
    const rough = noiseField(seed, 16 * (i > 1 ? 2 : 1));
    const fine = noiseField(seed + 50, 64);
    const cells = 16 * (i > 1 ? 2 : 1);
    return (x: number, y: number) =>
      rough((x / n) * cells, (y / n) * cells) * 0.7 + fine((x / n) * 64, (y / n) * 64) * 0.3;
  });
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      fields.forEach((f, c) => {
        data[(y * n + x) * 4 + c] = f(x, y) * 255;
      });
    }
  }
  const t = new DataTexture(data, n, n, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const head = /* glsl */ `
varying vec2 vField;
uniform sampler2D uSharp;
uniform sampler2D uSoft;
uniform sampler2D uNoise;
uniform sampler2D uGrass;
uniform sampler2D uDry;
uniform sampler2D uDirt;
uniform sampler2D uCobbles;
uniform float uTime;
uniform float uSide;
float gWater;
float gWet;
vec2 gRipple;
float lum(vec3 c) { return dot(c, vec3(0.3, 0.6, 0.1)); }
`;

const color = /* glsl */ `
vec2 fieldUv = vField / uSide;
vec2 inField = step(vec2(0.0), fieldUv) * step(fieldUv, vec2(1.0));
float onMap = inField.x * inField.y;
vec4 wide = texture2D(uNoise, vField * 0.0068);
vec4 fine = texture2D(uNoise, vField * 0.061);
// The edge of every patch follows the grain of the ground instead of a clean line.
vec2 waver = ((fine.xy - 0.5) * 0.5 + (wide.ba - 0.5) * 1.2) / uSide;
vec4 sharp = texture2D(uSharp, fieldUv + waver) * onMap;
vec4 soft = texture2D(uSoft, fieldUv) * onMap;

vec3 grass = texture2D(uGrass, vField * 0.21).rgb;
grass = mix(grass, texture2D(uGrass, vField.yx * 0.063 + 0.37).rgb, 0.45);
vec3 dry = mix(texture2D(uDry, vField * 0.19).rgb, texture2D(uDry, vField.yx * 0.057).rgb, 0.4);
float thirst = clamp(smoothstep(0.3, 0.86, wide.r + (lum(dry) - 0.4) * 0.5) * 0.62 - soft.b * 0.6, 0.0, 1.0);
// Straw of the picture is yellower than an autumn field after rain.
dry = mix(vec3(lum(dry)), dry, 0.72) * vec3(0.86, 0.88, 0.78);
vec3 land = mix(grass * vec3(1.02, 1.12, 0.92), dry, thirst);
land *= 0.86 + 0.28 * wide.g;
land = mix(land, land * vec3(0.82, 1.02, 0.78), soft.b * 0.7);

vec3 dirt = texture2D(uDirt, vField * 0.17).rgb;
// Clay of the picture is redder than wet city mud.
dirt = mix(vec3(lum(dirt)), dirt, 0.5) * vec3(1.16, 1.12, 0.98) * (0.9 + 0.3 * wide.b);
float bare = smoothstep(0.3, 0.72, sharp.g * 1.15 + (fine.b - 0.5) * 0.34 + (lum(dirt) - 0.35) * 0.35);
land = mix(land, dirt, bare);
vec3 stone = texture2D(uCobbles, vField * 0.24).rgb * (0.82 + 0.3 * wide.b);
float paved = smoothstep(0.36, 0.58, sharp.r + (fine.a - 0.5) * 0.5);
// Grass and mud creep between the stones at the edge.
paved *= smoothstep(-0.1, 0.25, sharp.r - 0.35 + lum(stone) * 0.6);
land = mix(land, stone, paved);
land *= 1.0 - soft.g * 0.42;

// After the rain: dark damp ground, and puddles where the noise is low.
float low = smoothstep(0.66, 0.8, texture2D(uNoise, vField * 0.0052 + 0.21).b * 0.92 + fine.g * 0.1) * max(paved, bare * 0.8);
gWet = low * onMap;
land *= mix(1.0, 0.5, gWet);

gWater = smoothstep(0.45, 0.55, sharp.b);
float shore = clamp(soft.r * 1.7 - 0.55, 0.0, 1.0);
float bank = smoothstep(0.12, 0.42, soft.r) * (1.0 - gWater);
land = mix(land, dirt * 0.62, bank * 0.85);
vec2 flow = vec2(uTime * 0.013, uTime * 0.009);
vec4 r1 = texture2D(uNoise, vField * 0.085 + flow);
vec4 r2 = texture2D(uNoise, vField * 0.19 - flow.yx * 1.6);
gRipple = (r1.ab + r2.ga - 1.0);
vec3 deep = mix(vec3(0.062, 0.088, 0.07), vec3(0.016, 0.036, 0.04), shore);
// Thin foam along the bank, and only there.
float veins = 1.0 - smoothstep(0.0, 0.07, abs(r1.r - r2.b));
float edge = 1.0 - smoothstep(0.0, 0.16, abs(sharp.b - 0.62));
deep = mix(deep, vec3(0.3, 0.32, 0.28), max(edge * 0.5, veins * 0.16) * (0.5 + 0.5 * r1.g));
diffuseColor.rgb = mix(land, deep, gWater);
`;

const roughness = /* glsl */ `
float roughnessFactor = mix(mix(0.94, 0.62, paved * 0.7), 0.16, gWet);
roughnessFactor = mix(roughnessFactor, 0.2, gWater);
`;

const relief = /* glsl */ `
{
  vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  vec3 east = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
  vec3 south = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
  float grain = lum(diffuseColor.rgb);
  vec2 slope = vec2(dFdx(grain), dFdy(grain));
  float far = smoothstep(30.0, 140.0, vViewPosition.z);
  vec2 bump = gRipple * gWater * mix(0.11, 0.05, far) + gRipple * gWet * 0.015;
  normal = normalize(up + (east * bump.x + south * bump.y) - (east * slope.x - south * slope.y) * (1.0 - gWater) * (1.0 - gWet) * mix(1.6, 0.0, far));
}
`;

export interface Ground {
  mesh: Mesh;
  /** Seconds: water flows. */
  setTime(seconds: number): void;
  dispose(): void;
}

/** The field from above: one plane, everything on it is painted by the map. */
export async function createGround(
  map: FieldMap,
  { detail, castle = [] }: { detail: number; castle?: readonly (readonly [number, number, number])[] },
): Promise<Ground> {
  const [grass, dry, dirt, cobbles] = await Promise.all([
    surface("grass"),
    surface("meadow-dry"),
    surface("dirt-road"),
    surface("cobbles"),
  ]);
  const { sharp, soft } = paintMasks(map, detail, castle);
  const noise = noisePicture();
  const uniforms: Record<string, IUniform> = {
    uSharp: { value: sharp },
    uSoft: { value: soft },
    uNoise: { value: noise },
    uGrass: { value: grass },
    uDry: { value: dry },
    uDirt: { value: dirt },
    uCobbles: { value: cobbles },
    uTime: { value: 0 },
    uSide: { value: map.size / 100 },
  };
  const material = new MeshStandardMaterial({ roughness: 1, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vField;\nuniform float uSide;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvField = position.xz + uSide * 0.5;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${head}`)
      .replace("#include <color_fragment>", color)
      .replace("#include <roughnessmap_fragment>", roughness)
      .replace("#include <normal_fragment_maps>", relief)
      // Water and puddles mirror the torn clouds, not the brightest strip of the sky.
      .replace(
        "#include <aomap_fragment>",
        // The sun in a puddle is a glint: as strong as on polished metal it is a white hole in the ground.
        `reflectedLight.indirectSpecular *= mix(mix(1.0, 0.7, gWet), 0.42, gWater);
        reflectedLight.directSpecular *= mix(1.0, 0.12, gWet * (1.0 - gWater));`,
      );
  };
  const geometry = new PlaneGeometry(plane, plane, 1, 1).rotateX(-Math.PI / 2);
  const mesh = new Mesh(geometry, material);
  mesh.receiveShadow = true;
  return {
    mesh,
    setTime(seconds) {
      (uniforms.uTime as IUniform<number>).value = seconds;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      for (const t of [sharp, soft, noise]) t.dispose();
      mesh.removeFromParent();
    },
  };
}
