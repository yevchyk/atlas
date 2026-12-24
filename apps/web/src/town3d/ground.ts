import {
  BufferGeometry,
  CanvasTexture,
  DataTexture,
  Float32BufferAttribute,
  Group,
  type IUniform,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  RGBAFormat,
} from "three";
import { noiseField } from "../battle3d/grain";
import { type LampLight, lampColor, lampHead } from "./lamps";
import { type Land, pondLevel, roadLines } from "./land";
import { tile } from "./paints";
import { plots } from "./plan";

/** Side of the painted square in the middle, metres. */
const field = 220;

/** What lies where: red is stone paving, green is trodden earth, blue is lush grass. */
function paintMask(size: number): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("no 2d canvas");
  const k = size / field;
  const at = (v: number) => (v + field / 2) * k;
  c.fillStyle = "#000";
  c.fillRect(0, 0, size, size);
  c.lineCap = c.lineJoin = "round";
  c.globalCompositeOperation = "lighten";
  const blot = (x: number, z: number, r: number, color: string) => {
    const g = c.createRadialGradient(at(x), at(z), r * k * 0.35, at(x), at(z), r * k);
    g.addColorStop(0, `rgb(${color})`);
    g.addColorStop(1, "rgb(0,0,0)");
    c.fillStyle = g;
    c.beginPath();
    c.arc(at(x), at(z), r * k, 0, Math.PI * 2);
    c.fill();
  };
  for (const [name, p] of Object.entries(plots)) {
    if (name === "square" || name === "crown") blot(p.x, p.z + (name === "crown" ? 3 : 0), p.reach * 1.45, "255,120,0");
    else blot(p.x, p.z, p.reach * 1.15, "0,215,0");
  }
  for (const { road, line } of roadLines) {
    const stroke = (wide: number, color: string) => {
      c.beginPath();
      for (const [x, z] of line as Array<[number, number]>) c.lineTo(at(x), at(z));
      c.strokeStyle = color;
      c.lineWidth = wide * k;
      c.stroke();
    };
    stroke(road.wide + 3, "rgb(0,110,0)");
    stroke(road.wide + 1.4, "rgb(0,200,0)");
    if (road.paved) stroke(road.wide, "rgb(255,120,0)");
  }
  const t = new CanvasTexture(canvas);
  t.flipY = false;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 4;
  return t;
}

/** Slow noise in four channels. */
function noisePicture(): DataTexture {
  const n = 256;
  const fields = [3, 5, 7, 9].map((seed, i) => {
    const cells = i > 1 ? 32 : 16;
    const [rough, fine] = [noiseField(seed, cells), noiseField(seed + 50, 64)];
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

/** Rings around the hill: close together where the town is, wide apart under the forest. */
function rings(fine: number): number[] {
  const out: number[] = [0];
  let r = 0;
  let step = fine;
  while (r < 880) {
    r += step;
    out.push(r);
    if (r > 138) step *= 1.17;
  }
  return out;
}

const landHead = /* glsl */ `
varying vec3 vPlace;
varying vec3 vUp;
uniform sampler2D uMask;
uniform sampler2D uNoise;
uniform sampler2D uGrass;
uniform sampler2D uDry;
uniform sampler2D uDirt;
uniform sampler2D uCobbles;
uniform sampler2D uRock;
float gWet;
float lum(vec3 c) { return dot(c, vec3(0.3, 0.6, 0.1)); }
`;

const landColor = /* glsl */ `
vec2 spot = vPlace.xz;
vec4 wide = texture2D(uNoise, spot * 0.0068);
vec4 fine = texture2D(uNoise, spot * 0.061);
vec2 waver = ((fine.xy - 0.5) * 0.6 + (wide.ba - 0.5) * 1.1);
vec2 maskUv = (spot + waver) / ${field.toFixed(1)} + 0.5;
vec2 inField = step(vec2(0.0), maskUv) * step(maskUv, vec2(1.0));
vec4 mask = texture2D(uMask, maskUv) * inField.x * inField.y;
float distant = smoothstep(130.0, 330.0, length(vViewPosition));

vec3 grass = texture2D(uGrass, spot * 0.19).rgb;
grass = mix(grass, texture2D(uGrass, spot.yx * 0.055 + 0.37).rgb, 0.5);
vec3 dry = mix(texture2D(uDry, spot * 0.17).rgb, texture2D(uDry, spot.yx * 0.051).rgb, 0.45);
dry = mix(vec3(lum(dry)), dry, 0.8) * vec3(0.88, 0.88, 0.74);
float thirst = smoothstep(0.34, 0.84, wide.r + (lum(dry) - 0.4) * 0.5) * 0.7;
vec3 land = mix(grass * vec3(1.35, 1.42, 1.05), dry, thirst);
land *= 0.82 + 0.36 * wide.g;

vec3 dirt = texture2D(uDirt, spot * 0.16).rgb;
dirt = mix(vec3(lum(dirt)), dirt, 0.6) * vec3(1.35, 1.26, 1.08) * (0.86 + 0.3 * wide.b);
float bare = smoothstep(0.3, 0.72, mask.g * 1.1 + (fine.b - 0.5) * 0.4 + (lum(dirt) - 0.35) * 0.35);
land = mix(land, dirt, bare);
vec3 way = normalize(vUp);
float steep = 1.0 - way.y;
vec3 paving = texture2D(uCobbles, spot * 0.26).rgb * (0.95 + 0.35 * wide.b);
float paved = smoothstep(0.34, 0.6, mask.r + (fine.a - 0.5) * 0.4);
paved *= smoothstep(-0.1, 0.25, mask.r - 0.3 + lum(paving) * 0.6);
// Nobody paves a cliff.
paved *= 1.0 - smoothstep(0.09, 0.2, steep);
land = mix(land, paving, paved);

// Bare rock where it is steep, in layers one over another.
vec3 turnTo = pow(abs(way), vec3(3.0));
float bend = turnTo.x / (turnTo.x + turnTo.z + 1e-4);
vec2 rockUv = vec2(mix(vPlace.x, vPlace.z, step(0.5, bend)), vPlace.y);
vec3 rock = texture2D(uRock, rockUv * 0.11).rgb * 0.62 + texture2D(uRock, rockUv * vec2(0.031, 0.05) + 0.3).rgb * 0.42;
rock *= vec3(1.02, 0.98, 0.9) * (0.75 + 0.5 * wide.g);
float cliff = smoothstep(0.16, 0.34, steep + (fine.r - 0.5) * 0.22 + (lum(rock) - 0.5) * 0.12) * (1.0 - bare * 0.7) * (1.0 - paved);
// Moss and grass hang over every ledge.
land = mix(land, mix(rock, land * 0.8, smoothstep(0.62, 0.8, fine.g + way.y * 0.25) * 0.6), cliff);

float forest = smoothstep(140.0, 235.0, length(spot));
land = mix(land, vec3(0.062, 0.078, 0.036) * (0.7 + 0.9 * wide.g) + vec3(0.035, 0.018, 0.0) * wide.r, forest * 0.88 * (1.0 - cliff));

// Wet stones at the waterline, puddles on the roads.
float shore = 1.0 - smoothstep(0.1, 1.6, vPlace.y + (fine.b - 0.5) * 0.9);
land = mix(land, dirt * 0.62, shore * (1.0 - cliff) * 0.9);
land *= mix(1.0, 0.6, 1.0 - smoothstep(-0.2, 0.8, vPlace.y));
gWet = smoothstep(0.62, 0.78, texture2D(uNoise, spot * 0.0071 + 0.21).b * 0.9 + fine.g * 0.12) * max(paved, bare * 0.85);
land *= mix(1.0, 0.52, gWet);
diffuseColor.rgb = land;
`;

const landRough = /* glsl */ `
float roughnessFactor = mix(mix(0.95, 0.66, paved * 0.7), 0.13, gWet);
`;

const landRelief = /* glsl */ `
{
  vec3 east = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
  vec3 south = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
  float grain = lum(diffuseColor.rgb);
  vec2 slope = vec2(dFdx(grain), dFdy(grain));
  float far = smoothstep(40.0, 170.0, length(vViewPosition));
  normal = normalize(normal - (east * slope.x - south * slope.y) * (1.0 - gWet) * mix(1.7, 0.0, far));
}
`;

const waterHead = /* glsl */ `
varying vec3 vPlace;
varying float vDeep;
uniform sampler2D uNoise;
uniform float uTime;
uniform float uCalm;
vec2 gRipple;
`;

const waterColor = /* glsl */ `
if (vDeep < -0.05) discard;
vec2 spot = vPlace.xz;
vec2 flow = vec2(uTime * 0.011, uTime * 0.008) * uCalm;
vec4 r1 = texture2D(uNoise, spot * 0.05 + flow);
vec4 r2 = texture2D(uNoise, spot * 0.13 - flow.yx * 1.7);
vec4 r3 = texture2D(uNoise, spot * 0.012 + flow * 0.4);
gRipple = (r1.ab + r2.ga - 1.0) * (0.6 + r3.r * 0.8);
float shallow = 1.0 - smoothstep(0.0, 2.2, vDeep);
vec3 deep = mix(vec3(0.014, 0.034, 0.038), vec3(0.085, 0.09, 0.058), shallow * 0.9);
float veins = 1.0 - smoothstep(0.0, 0.06, abs(r1.r - r2.b));
float edge = 1.0 - smoothstep(0.0, 0.42, vDeep + (r2.r - 0.5) * 0.5);
deep = mix(deep, vec3(0.42, 0.45, 0.42), clamp(edge * 0.75 + veins * 0.1 * uCalm, 0.0, 1.0));
diffuseColor.rgb = deep;
`;

const waterRelief = /* glsl */ `
{
  vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  vec3 east = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
  vec3 south = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
  float far = smoothstep(40.0, 260.0, length(vViewPosition));
  normal = normalize(up + (east * gRipple.x + south * gRipple.y) * mix(0.2, 0.05, far) * uCalm);
}
`;

export interface Earth {
  group: Group;
  setTime(seconds: number): void;
  dispose(): void;
}

/** The hill, the river around it and the land to the end of the world. */
export async function createEarth(land: Land, light: LampLight, plain: boolean): Promise<Earth> {
  const [grass, dry, dirt, cobbles, rock] = await Promise.all([
    tile("grass"),
    tile("meadow-dry"),
    tile("dirt-road"),
    tile("cobbles"),
    tile("rock"),
  ]);
  const group = new Group();
  const mask = paintMask(plain ? 1024 : 2048);
  const noise = noisePicture();
  const time: IUniform<number> = { value: 0 };

  const around = plain ? 192 : 256;
  const radii = rings(plain ? 1.7 : 1.25);
  const position: number[] = [];
  const high: number[] = [];
  for (const r of radii) {
    for (let i = 0; i < around; i++) {
      const a = (i / around) * Math.PI * 2;
      const [x, z] = [Math.sin(a) * r, Math.cos(a) * r];
      const y = land.heightAt(x, z);
      position.push(x, y, z);
      high.push(y);
    }
  }
  const index: number[] = [];
  const wet: number[] = [];
  for (let k = 0; k + 1 < radii.length; k++) {
    for (let i = 0; i < around; i++) {
      const j = (i + 1) % around;
      const [a, b, c, d] = [k * around + i, k * around + j, (k + 1) * around + j, (k + 1) * around + i];
      index.push(a, d, c);
      if (k > 0) index.push(a, c, b);
      if ([a, b, c, d].some((v) => (high[v] as number) < 0.3)) {
        wet.push(a, d, c);
        if (k > 0) wet.push(a, c, b);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const material = new MeshStandardMaterial({ roughness: 1, metalness: 0 });
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uMask: { value: mask },
      uNoise: { value: noise },
      uGrass: { value: grass },
      uDry: { value: dry },
      uDirt: { value: dirt },
      uCobbles: { value: cobbles },
      uRock: { value: rock },
      uLampMap: light.map,
      uLampPower: light.power,
    });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPlace;\nvarying vec3 vUp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlace = position;\nvUp = normal;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${landHead}\n${lampHead}`)
      .replace("#include <color_fragment>", landColor)
      .replace("#include <roughnessmap_fragment>", landRough)
      .replace("#include <emissivemap_fragment>", lampColor("vPlace"))
      .replace("#include <normal_fragment_maps>", landRelief)
      .replace("#include <aomap_fragment>", "reflectedLight.indirectSpecular *= mix(1.0, 0.75, gWet);");
  };
  const earth = new Mesh(geometry, material);
  earth.receiveShadow = true;
  earth.castShadow = true;
  group.add(earth);

  const waters: Array<{ mesh: Mesh; material: MeshStandardMaterial }> = [];
  const pour = (g: BufferGeometry, calm: number) => {
    const m = new MeshStandardMaterial({ roughness: 0.07, metalness: 0 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uNoise: { value: noise }, uTime: time, uCalm: { value: calm } });
      s.vertexShader = s.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute float deep;\nvarying float vDeep;\nvarying vec3 vPlace;",
        )
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlace = position;\nvDeep = deep;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", `#include <common>\n${waterHead}`)
        .replace("#include <color_fragment>", waterColor)
        .replace("#include <normal_fragment_maps>", waterRelief);
    };
    const mesh = new Mesh(g, m);
    mesh.receiveShadow = true;
    group.add(mesh);
    waters.push({ mesh, material: m });
  };
  const riverShape = new BufferGeometry();
  riverShape.setAttribute(
    "position",
    new Float32BufferAttribute(
      position.map((v, i) => (i % 3 === 1 ? 0 : v)),
      3,
    ),
  );
  riverShape.setAttribute(
    "normal",
    new Float32BufferAttribute(
      position.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  riverShape.setAttribute(
    "deep",
    new Float32BufferAttribute(
      high.map((y) => -y),
      1,
    ),
  );
  riverShape.setIndex(wet);
  pour(riverShape, 1);

  if (land.pond) {
    const p = plots["kin-4"];
    const [ps, ns, ds, is]: [number[], number[], number[], number[]] = [[], [], [], []];
    const [rows, spokes] = [14, 48];
    for (let k = 0; k <= rows; k++) {
      for (let i = 0; i < spokes; i++) {
        const [a, r] = [(i / spokes) * Math.PI * 2, (k / rows) * 14];
        const [x, z] = [p.x + Math.sin(a) * r, p.z + Math.cos(a) * r];
        ps.push(x, pondLevel, z);
        ns.push(0, 1, 0);
        ds.push(pondLevel - land.heightAt(x, z));
        if (k === rows) continue;
        const j = (i + 1) % spokes;
        is.push(k * spokes + i, (k + 1) * spokes + i, (k + 1) * spokes + j);
        if (k > 0) is.push(k * spokes + i, (k + 1) * spokes + j, k * spokes + j);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(ps, 3));
    g.setAttribute("normal", new Float32BufferAttribute(ns, 3));
    g.setAttribute("deep", new Float32BufferAttribute(ds, 1));
    g.setIndex(is);
    pour(g, 0.35);
  }

  return {
    group,
    setTime(seconds) {
      time.value = seconds;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      for (const w of waters) {
        w.mesh.geometry.dispose();
        w.material.dispose();
      }
      mask.dispose();
      noise.dispose();
      group.removeFromParent();
    },
  };
}
