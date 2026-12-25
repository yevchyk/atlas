import {
  type BufferGeometry,
  type Camera,
  ClampToEdgeWrapping,
  Color,
  DataArrayTexture,
  DataTexture,
  DynamicDrawUsage,
  FloatType,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  type IUniform,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  NearestFilter,
  RepeatWrapping,
  RGBADepthPacking,
  RGBAFormat,
  SRGBColorSpace,
  type Texture,
  Vector3,
  Vector4,
} from "three";
import type { BakedModel, ClipInfo, ClipName, ModelVariant } from "./build";
import { type Palette, paletteBytes, paletteOf, slotIds, slotIndex, slotSurface } from "./materials";
import type { Lod } from "./mesh";
import { drawTiles, tileSize } from "./tiles";

/** Numbers per fighter on the graphics card: place, animation, looks. */
const stride = 12;

let sharedTiles: DataArrayTexture | null = null;
/** The detail tiles are the same for every model, so they are drawn and uploaded once. */
function tilesTexture(): DataArrayTexture {
  if (sharedTiles) return sharedTiles;
  const data = drawTiles();
  const texture = new DataArrayTexture(data, tileSize, tileSize, data.length / (tileSize * tileSize * 4));
  texture.format = RGBAFormat;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  sharedTiles = texture;
  return texture;
}

const blank = () => {
  const t = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat);
  t.needsUpdate = true;
  return t;
};

const vertexHead = /* glsl */ `
uniform highp sampler2D uBones;
uniform highp sampler2D uPalette;
uniform vec3 uSurface[${slotIds.length}];
attribute vec2 duv;
attribute vec4 aMat;
attribute vec4 aBones;
attribute vec4 iPlace;
attribute vec4 iAnim;
attribute vec4 iLook;
varying vec3 vBase;
varying vec3 vTrim;
varying vec4 vSurf;
varying vec3 vTile;
varying vec2 vSkinUv;
varying float vFlash;

mat4 boneAt(float joint, float row) {
  int x = int(joint + 0.5) * 3;
  int y = int(row + 0.5);
  vec4 a = texelFetch(uBones, ivec2(x, y), 0);
  vec4 b = texelFetch(uBones, ivec2(x + 1, y), 0);
  vec4 c = texelFetch(uBones, ivec2(x + 2, y), 0);
  return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
}
mat4 poseAt(float row) {
  mat4 m = boneAt(aBones.x, row);
#ifndef FAR
  float w = aMat.w / 255.0;
  if (w > 0.0) m = m * (1.0 - w) + boneAt(aBones.y, row) * w;
#endif
  return m;
}
mat4 crowdPose() {
#ifdef FAR
  mat4 m = poseAt(iAnim.z < 0.5 ? iAnim.x : iAnim.y);
#else
  mat4 m = poseAt(iAnim.x) * (1.0 - iAnim.z) + poseAt(iAnim.y) * iAnim.z;
  if (iLook.y > 0.001) m = m * (1.0 - iLook.y) + poseAt(iLook.x) * iLook.y;
#endif
  return m;
}
vec3 crowdTurn(vec3 p) {
  float c = cos(iPlace.w);
  float s = sin(iPlace.w);
  return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x);
}
`;

const vertexNormal = /* glsl */ `
mat4 crowdMatrix = crowdPose();
vec3 objectNormal = crowdTurn(normalize(mat3(crowdMatrix) * normal));
`;

const vertexPlace = /* glsl */ `
vec3 transformed = crowdTurn((crowdMatrix * vec4(position, 1.0)).xyz * iAnim.w) + iPlace.xyz;
`;

const vertexLook = /* glsl */ `
int slot = int(aMat.x + 0.5);
int paletteRow = int(floor(iLook.z));
vBase = texelFetch(uPalette, ivec2(slot, paletteRow), 0).rgb;
vBase = mix(vBase, texelFetch(uPalette, ivec2(int(aBones.z + 0.5), paletteRow), 0).rgb, aBones.w / 255.0);
vTrim = texelFetch(uPalette, ivec2(${slotIndex("trim")}, paletteRow), 0).rgb;
// Two fighters in the same coat still differ: each one gets a slightly lighter or darker dye.
float dye = fract(iLook.z);
bool dyed = slot == ${slotIndex("cloth")} || slot == ${slotIndex("cloth2")} || slot == ${slotIndex("hide")};
vBase *= dyed ? 0.72 + 0.56 * dye : 0.9 + 0.2 * dye;
vSurf = vec4(uSurface[slot], aMat.z / 255.0);
vTile = vec3(duv, aMat.y);
vSkinUv = uv;
vFlash = iLook.w;
`;

const fragmentHead = /* glsl */ `
uniform mediump sampler2DArray uTiles;
uniform sampler2D uSkinMap;
uniform float uSkinOn;
uniform vec3 uFlash;
uniform vec4 uMood;
varying vec3 vBase;
varying vec3 vTrim;
varying vec4 vSurf;
varying vec3 vTile;
varying vec2 vSkinUv;
varying float vFlash;
`;

const fragmentColor = /* glsl */ `
#ifdef FAR
vec4 crowdTile = vec4(0.5, 0.0, 0.5, 0.5);
#else
vec4 crowdTile = texture(uTiles, vec3(vTile.xy, floor(vTile.z + 0.5)));
#endif
vec3 crowdBase = mix(vBase, vTrim, crowdTile.g);
crowdBase *= mix(0.4, 1.6, crowdTile.r);
vec4 crowdSkin = texture2D(uSkinMap, vSkinUv);
crowdBase = mix(crowdBase, crowdSkin.rgb, crowdSkin.a * uSkinOn);
float crowdOpen = vSurf.w;
diffuseColor.rgb = crowdBase * mix(0.5, 1.0, crowdOpen);
// A blow lights a figure up in its own colour: a dark giant must not turn into plaster.
diffuseColor.rgb = diffuseColor.rgb * (1.0 + vFlash * 1.3) + uFlash * (vFlash * 0.05);
`;

const fragmentBump = /* glsl */ `
#ifdef CLOSE
{
  // Relief from the tile's height, without tangents (the usual bump mapping by screen derivatives).
  float layer = floor(vTile.z + 0.5);
  vec2 du = dFdx(vTile.xy);
  vec2 dv = dFdy(vTile.xy);
  float gx = (texture(uTiles, vec3(vTile.xy + du, layer)).a - crowdTile.a) * 0.006;
  float gy = (texture(uTiles, vec3(vTile.xy + dv, layer)).a - crowdTile.a) * 0.006;
  vec3 px = normalize(dFdx(-vViewPosition)) * length(du) * 0.25;
  vec3 py = normalize(dFdy(-vViewPosition)) * length(dv) * 0.25;
  vec3 r1 = cross(py, normal);
  vec3 r2 = cross(normal, px);
  float det = dot(px, r1) * faceDirection;
  vec3 g = sign(det) * (gx * r1 + gy * r2);
  // Far or grazing surfaces would sparkle: fade the relief out as the pattern gets finer than pixels.
  float keep = 1.0 - smoothstep(0.02, 0.06, max(length(du), length(dv)));
  normal = normalize(abs(det) * normal - g * keep * uMood.y);
}
#endif
`;

const fragmentLight = /* glsl */ `
{
  float crowdAo = mix(0.35, 1.0, crowdOpen);
  reflectedLight.indirectDiffuse *= crowdAo;
  reflectedLight.indirectSpecular *= crowdAo * crowdAo;
  // A cool edge against the ground: figures stay readable from above.
  float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
  reflectedLight.indirectDiffuse += (diffuseColor.rgb * 0.7 + 0.05) * rim * uMood.x * crowdAo;
}
`;

interface CrowdUniforms {
  [name: string]: IUniform;
  uBones: IUniform<DataTexture>;
  uPalette: IUniform<DataTexture>;
  uSurface: IUniform<Vector3[]>;
  uTiles: IUniform<DataArrayTexture>;
  uSkinMap: IUniform<Texture>;
  uSkinOn: IUniform<number>;
  uFlash: IUniform<Color>;
  uMood: IUniform<Vector4>;
}

function colorMaterial(uniforms: CrowdUniforms, level: "CLOSE" | "NEAR" | "FAR"): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 1, metalness: 1 });
  material.defines = { ...material.defines, [level]: "" };
  material.customProgramCacheKey = () => `crowd-${level}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${vertexHead}`)
      .replace("#include <beginnormal_vertex>", vertexNormal)
      .replace("#include <begin_vertex>", `${vertexPlace}\n${vertexLook}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${fragmentHead}`)
      .replace("#include <color_fragment>", fragmentColor)
      .replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor = clamp(vSurf.x + (crowdTile.b - 0.5) * 0.9, 0.08, 1.0);",
      )
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurf.y;")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${fragmentBump}`)
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += crowdBase * vSurf.z * 1.6;")
      .replace("#include <aomap_fragment>", fragmentLight);
  };
  return material;
}

function shadowMaterial(uniforms: CrowdUniforms): MeshDepthMaterial {
  const material = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  material.defines = { ...material.defines, FAR: "" };
  material.customProgramCacheKey = () => "crowd-shadow";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${vertexHead}`)
      .replace("#include <begin_vertex>", `mat4 crowdMatrix = crowdPose();\n${vertexPlace}`);
  };
  return material;
}

/** Where one fighter stands and what they are doing at this moment. */
export interface CrowdItem {
  x: number;
  y: number;
  z: number;
  /** Radians; 0 looks along +z. */
  yaw: number;
  scale?: number;
  clip: ClipName;
  /** Seconds since the clip began; loops wrap, others stay on the last frame. */
  time: number;
  /** The clip the fighter is leaving, and how much of it is still left (1 → 0). */
  from?: { clip: ClipName; time: number; weight: number };
  /** Row of the palette (see `setPalettes`) and the shade of the dye, 0..1. */
  palette?: number;
  dye?: number;
  /** Flash of a hit, 0..1. */
  flash?: number;
}

/** Row of the bone texture for a moment of a clip. */
export function clipRow(clip: ClipInfo, seconds: number): number {
  const at = (Math.max(0, seconds) / clip.seconds) * (clip.loop ? clip.frames : clip.frames - 1);
  return clip.loop ? at % clip.frames : Math.min(at, clip.frames - 1);
}

class Batch {
  readonly mesh: Mesh;
  private geometry: InstancedBufferGeometry;
  private buffer: InstancedInterleavedBuffer;
  data: Float32Array;
  count = 0;

  constructor(source: BufferGeometry, material: MeshStandardMaterial, shadow: MeshDepthMaterial, capacity: number) {
    this.geometry = new InstancedBufferGeometry();
    this.geometry.index = source.index;
    for (const [name, attribute] of Object.entries(source.attributes)) this.geometry.setAttribute(name, attribute);
    this.data = new Float32Array(capacity * stride);
    this.buffer = this.attach(this.data);
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.customDepthMaterial = shadow;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
  }

  private attach(data: Float32Array): InstancedInterleavedBuffer {
    const buffer = new InstancedInterleavedBuffer(data, stride);
    buffer.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute("iPlace", new InterleavedBufferAttribute(buffer, 4, 0));
    this.geometry.setAttribute("iAnim", new InterleavedBufferAttribute(buffer, 4, 4));
    this.geometry.setAttribute("iLook", new InterleavedBufferAttribute(buffer, 4, 8));
    return buffer;
  }

  /** The next free slot in the data. */
  next(): number {
    if ((this.count + 1) * stride > this.data.length) {
      const bigger = new Float32Array(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
      this.geometry.dispose();
      this.buffer = this.attach(bigger);
    }
    return this.count++ * stride;
  }

  finish(): void {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count === 0) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.count * stride);
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}

/**
 * Draws any number of fighters of one model: one draw call per outfit and level of detail.
 * Every frame: `begin()`, `add()` each fighter, `end()`.
 */
export class Crowd {
  readonly group = new Group();
  private batches: Batch[][];
  private uniforms: CrowdUniforms;
  private materials: MeshStandardMaterial[];
  private shadow: MeshDepthMaterial;
  private blankSkin = blank();

  constructor(
    readonly model: BakedModel,
    capacity = 48,
  ) {
    const joints = model.rig.joints.length;
    // The matrices are stored row by row: three texels per joint.
    const bones = new DataTexture(model.matrices, joints * 3, model.rows, RGBAFormat, FloatType);
    bones.minFilter = NearestFilter;
    bones.magFilter = NearestFilter;
    bones.needsUpdate = true;
    this.uniforms = {
      uBones: { value: bones },
      uPalette: { value: this.paletteTexture([paletteOf(model.recipe)]) },
      uSurface: {
        value: slotIds.map((id) => {
          const s = slotSurface[id];
          return new Vector3(s.roughness, s.metalness, s.glow);
        }),
      },
      uTiles: { value: tilesTexture() },
      uSkinMap: { value: this.blankSkin },
      uSkinOn: { value: 0 },
      uFlash: { value: new Color("#fff1dc") },
      uMood: { value: new Vector4(0.55, 1, 0, 0) },
    };
    this.materials = (["CLOSE", "NEAR", "FAR"] as const).map((level) => colorMaterial(this.uniforms, level));
    this.shadow = shadowMaterial(this.uniforms);
    this.batches = model.variants.map((variant: ModelVariant) =>
      variant.lods.map((geometry, lod) => {
        const batch = new Batch(geometry, this.materials[lod] as MeshStandardMaterial, this.shadow, capacity);
        this.group.add(batch.mesh);
        return batch;
      }),
    );
  }

  private paletteTexture(rows: readonly Palette[]): DataTexture {
    const width = slotIds.length;
    const data = new Uint8Array(width * 4 * rows.length);
    rows.forEach((row, i) => {
      data.set(paletteBytes(row), i * width * 4);
    });
    const texture = new DataTexture(data, width, rows.length, RGBAFormat);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = NearestFilter;
    texture.magFilter = NearestFilter;
    texture.wrapS = ClampToEdgeWrapping;
    texture.needsUpdate = true;
    return texture;
  }

  /** Sets of colours fighters can wear, for example one per army. Changing them never rebuilds a mesh. */
  setPalettes(rows: readonly Palette[]): void {
    this.uniforms.uPalette.value.dispose();
    this.uniforms.uPalette.value = this.paletteTexture(rows);
  }

  /** A painted texture over the model. Where it is transparent, the palette shows through. */
  setSkin(texture: Texture | null): void {
    this.uniforms.uSkinMap.value = texture ?? this.blankSkin;
    this.uniforms.uSkinOn.value = texture ? 1 : 0;
  }

  begin(): void {
    for (const variant of this.batches) for (const batch of variant) batch.count = 0;
  }

  add(variant: number, lod: Lod, item: CrowdItem): void {
    const lods = this.batches[variant % this.batches.length] as Batch[];
    const batch = lods[Math.min(lod, lods.length - 1)] as Batch;
    const i = batch.next();
    const d = batch.data;
    const clip = this.model.clips[item.clip];
    const row = clipRow(clip, item.time);
    const low = Math.floor(row);
    const high = clip.loop ? (low + 1) % clip.frames : Math.min(low + 1, clip.frames - 1);
    d[i] = item.x;
    d[i + 1] = item.y;
    d[i + 2] = item.z;
    d[i + 3] = item.yaw;
    d[i + 4] = clip.start + low;
    d[i + 5] = clip.start + high;
    d[i + 6] = row - low;
    d[i + 7] = item.scale ?? 1;
    if (item.from && item.from.weight > 0) {
      const old = this.model.clips[item.from.clip];
      d[i + 8] = old.start + Math.floor(clipRow(old, item.from.time));
      d[i + 9] = item.from.weight;
    } else {
      d[i + 8] = 0;
      d[i + 9] = 0;
    }
    d[i + 10] = (item.palette ?? 0) + Math.min(0.99, Math.max(0, item.dye ?? 0.5));
    d[i + 11] = item.flash ?? 0;
  }

  end(): void {
    for (const variant of this.batches) for (const batch of variant) batch.finish();
  }

  set castShadow(on: boolean) {
    for (const variant of this.batches) for (const batch of variant) batch.mesh.castShadow = on;
  }

  /** Triangles of one fighter at a level of detail. */
  triangles(variant: number, lod: Lod): number {
    const g = this.model.variants[variant % this.model.variants.length]?.lods[lod];
    return (g?.index?.count ?? 0) / 3;
  }

  dispose(): void {
    for (const variant of this.batches) for (const batch of variant) batch.dispose();
    for (const variant of this.model.variants) for (const g of variant.lods) g.dispose();
    for (const m of this.materials) m.dispose();
    this.shadow.dispose();
    this.uniforms.uBones.value.dispose();
    this.uniforms.uPalette.value.dispose();
    this.blankSkin.dispose();
    this.group.removeFromParent();
  }
}

/** The level of detail for a figure that is `pixels` tall on the screen. */
export function lodFor(pixels: number, near = 210, far = 46): Lod {
  return pixels > near ? 0 : pixels > far ? 1 : 2;
}

/** How tall something looks on the screen, in pixels. */
export function pixelsTall(height: number, distance: number, camera: Camera, screenHeight: number): number {
  const focal = camera.projectionMatrix.elements[5] as number;
  return (height * focal * screenHeight) / (2 * Math.max(distance, 0.01));
}
