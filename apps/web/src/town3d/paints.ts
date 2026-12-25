import {
  CanvasTexture,
  Color,
  DataTexture,
  DoubleSide,
  Group,
  type IUniform,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  RGBADepthPacking,
  RGBAFormat,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
} from "three";
import { noiseField } from "../battle3d/grain";
import { Shape, type Vec } from "../battle3d/shape";
import { cutHouses } from "../battle3d/sight";
import { type SurfaceName, surface, windowPictures } from "../battle3d/tiles";
import { type PartOf, Stock } from "../battle3d/town";
import { type LampLight, lampColor, lampHead } from "./lamps";

/** Surfaces only the town has. A painting with the same name in battle3d/art/textures takes over. */
export const townSurfaces = ["thatch", "log", "roof-shingles", "rock", "rust-sheet", "concrete"] as const;
export type TownSurface = (typeof townSurfaces)[number];

const painted = import.meta.glob("../battle3d/art/textures/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;

type Rgb = readonly [number, number, number];
const side = 256;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function draw(pixel: (u: number, v: number) => Rgb): Texture {
  const data = new Uint8Array(side * side * 4);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const c = pixel((x + 0.5) / side, (y + 0.5) / side);
      const i = (y * side + x) * 4;
      for (let k = 0; k < 3; k++) data[i + k] = Math.max(0, Math.min(255, c[k] as number));
      data[i + 3] = 255;
    }
  }
  const texture = new DataTexture(data, side, side, RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

const fract = (x: number) => x - Math.floor(x);

const drawers: Record<TownSurface, () => Texture> = {
  /** Bundles of straw laid in rows, each row over the one below. */
  thatch: () => {
    const [straw, wide, body] = [noiseField(201, 128), noiseField(203, 24), noiseField(205, 6)];
    return draw((u, v) => {
      const sway = (wide(u * 24, v * 6) - 0.5) * 0.03;
      const blade = straw((u + sway) * 128, v * 10);
      const fine = straw((u - sway) * 128 + 40, v * 26 + 9);
      const row = fract(v * 4 + (wide(u * 24, 3) - 0.5) * 0.16);
      const under = 1 - 0.34 * step(0.84, 0.99, row) - 0.14 * step(0.3, 0, row);
      const c = mix([112, 98, 74], [206, 190, 154], blade * 0.6 + fine * 0.5 - 0.04);
      const old = mix(c, [124, 122, 108], step(0.35, 0.75, body(u * 6, v * 6)) * 0.62);
      return [old[0] * under, old[1] * under, old[2] * under];
    });
  },
  /** The grain of one log runs along u. */
  log: () => {
    const [grain, body, crack] = [noiseField(211, 64), noiseField(213, 8), noiseField(215, 32)];
    return draw((u, v) => {
      const wave = (body(u * 8, v * 8) - 0.5) * 0.08;
      const g = grain(u * 5, (v + wave) * 64);
      const split = step(0.8, 0.9, crack(u * 3, (v + wave) * 32));
      const c = mix([118, 98, 76], [196, 172, 138], g * 0.75 + body(u * 8, v * 8) * 0.3);
      return mix(c, [58, 42, 30], split * 0.75);
    });
  },
  "roof-shingles": () => {
    const rows = 9;
    const [tone, grain] = [noiseField(221, 16), noiseField(223, 128)];
    return draw((u, v) => {
      const row = Math.floor(v * rows);
      const fy = fract(v * rows);
      const along = u * 11 + (row % 2 ? 0.5 : 0) + tone(row * 3.3, 2) * 0.3;
      const [plank, fx] = [Math.floor(along) % 11, fract(along)];
      const shade = tone(plank * 1.7 + 0.5, row * 2.3 + 0.5);
      const c = mix([98, 82, 64], [170, 146, 116], shade * 0.7 + grain(u * 128, v * 9) * 0.4);
      const moss = mix(c, [104, 108, 70], step(0.62, 0.9, tone(u * 16, v * 16)) * 0.55);
      const seam = fx < 0.055 ? 0.5 : 1;
      const edge = 1 - 0.55 * step(0.86, 1, fy) + 0.12 * step(0.2, 0, fy);
      return [moss[0] * seam * edge, moss[1] * seam * edge, moss[2] * seam * edge];
    });
  },
  /** Layers of limestone over a river. */
  rock: () => {
    const [big, mid, fine, block] = [noiseField(231, 5), noiseField(233, 14), noiseField(235, 48), noiseField(239, 16)];
    const beds = 7;
    return draw((u, v) => {
      // Beds of stone of different height, each broken into blocks of its own.
      const sway = v * beds + (big(u * 5, v * 5) - 0.5) * 0.9 + (mid(u * 14, 3) - 0.5) * 0.25;
      const [bed, fy] = [((Math.floor(sway) % beds) + beds) % beds, fract(sway)];
      const along = u * (3 + (bed % 3)) + block(bed * 2.3 + 0.5, 1.5) * 3 + (fine(u * 48, v * 48) - 0.5) * 0.1;
      const fx = fract(along);
      const face = block((Math.floor(along) % (3 + (bed % 3))) * 1.9 + bed * 3.1, 4.5);
      const grain = mid(u * 14, v * 14) * 0.45 + fine(u * 48, v * 48) * 0.55;
      const c = mix([122, 114, 101], [198, 189, 171], face * 0.5 + grain * 0.55);
      // Light on the upper edge, shade under the ledge.
      const ledge = 1 + 0.14 * step(0.3, 0.02, fy) - 0.36 * step(0.8, 0.98, fy);
      const joint = 1 - 0.3 * step(0.05, 0, Math.min(fx, 1 - fx)) * step(0.35, 0.6, grain + 0.1);
      const damp = 1 - 0.22 * step(0.5, 0.8, big(u * 5 + 2.5, v * 2.5));
      const k = ledge * joint * damp;
      return [c[0] * k, c[1] * k, c[2] * k];
    });
  },
  "rust-sheet": () => {
    const [body, spots, streak] = [noiseField(241, 8), noiseField(243, 20), noiseField(245, 64)];
    return draw((u, v) => {
      const wave = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 16);
      const rust = step(
        0.32,
        0.72,
        body(u * 8, v * 8) * 0.6 + spots(u * 20, v * 20) * 0.25 + streak(u * 64, v * 4) * 0.2,
      );
      const c = mix([128, 126, 118], mix([126, 86, 62], [98, 66, 50], spots(u * 20, v * 20)), rust);
      const seam = fract(v * 2) < 0.02 ? 0.55 : 1;
      const light = (0.74 + 0.34 * wave) * seam;
      return [c[0] * light, c[1] * light, c[2] * light];
    });
  },
  concrete: () => {
    const [body, fine, stain] = [noiseField(251, 6), noiseField(253, 64), noiseField(255, 32)];
    return draw((u, v) => {
      const c = mix([128, 126, 118], [182, 180, 170], body(u * 6, v * 6) * 0.6 + fine(u * 64, v * 64) * 0.4);
      const drip = step(0.6, 0.9, stain(u * 32, v * 2)) * 0.32;
      const joint = fract(u * 2) < 0.012 || fract(v * 2) < 0.012 ? 0.6 : 1;
      const k = (1 - drip) * joint;
      return [c[0] * k, c[1] * k, c[2] * k * 0.97];
    });
  },
};

const ready = new Map<string, Promise<Texture>>();

/** A tile by name, of the battlefield or of the town. Shared by every scene. */
export function tile(name: SurfaceName | TownSurface): Promise<Texture> {
  if (!(townSurfaces as readonly string[]).includes(name)) return surface(name as SurfaceName);
  const known = ready.get(name);
  if (known) return known;
  const url = Object.entries(painted).find(([path]) => path.endsWith(`/${name}.webp`))?.[1];
  const drawn = () => drawers[name as TownSurface]();
  const made = (url ? new TextureLoader().loadAsync(url).catch(drawn) : Promise.resolve(drawn())).then((t) => {
    t.wrapS = t.wrapT = RepeatWrapping;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.colorSpace = SRGBColorSpace;
    return t;
  });
  ready.set(name, made);
  return made;
}

/** Things of a building that live: they are drawn by others, the building only says where. */
export interface Extras {
  /** `dark`: not a chimney, something burns. */
  smokes: Array<{ at: Vec; big: number; dark?: boolean }>;
  fires: Array<{ at: Vec; big: number }>;
  lamps: Array<{ at: Vec; big: number }>;
  flags: Array<{ at: Vec; high: number; color: string; edge: string; big: number }>;
  /** Wheels, sails, vanes: spokes turning around an axis that looks along `yaw`. */
  wheels: Array<{ at: Vec; yaw: number; kind: "sails" | "gear" | "wheel"; big: number; speed: number }>;
  /** Those who live here, standing or doing something. */
  folk: Array<{ at: Vec; yaw: number; who: string; clip: "idle" | "walk" | "attack" | "shoot" | "cheer" }>;
  /** Hanging branches of the great willow. */
  strands: Array<{ at: Vec; long: number }>;
  /** Crowns of oaks over a trunk the building has drawn itself. */
  trees: Array<{ at: Vec; big: number }>;
}

const nothing = (): Extras => ({
  smokes: [],
  fires: [],
  lamps: [],
  flags: [],
  wheels: [],
  folk: [],
  strands: [],
  trees: [],
});

/** Everything a building of the town is made of, sorted by material. */
export class Stuff extends Stock {
  readonly thatch = new Shape();
  readonly logs = new Shape();
  readonly shingle = new Shape();
  readonly rock = new Shape();
  readonly rust = new Shape();
  readonly concrete = new Shape();
  readonly cloth = new Shape();
  /** Leaves in flat patches: vines, herbs, ivy, garden beds. */
  readonly leaves = new Shape();
  /** Shines by itself: lanterns, embers, runes. */
  readonly glow = new Shape();
  readonly extras = nothing();

  protected override get shapes(): Shape[] {
    const { thatch, logs, shingle, rock, rust, concrete, cloth, leaves, glow } = this;
    return [...super.shapes, thatch, logs, shingle, rock, rust, concrete, cloth, leaves, glow];
  }
}

type Part = PartOf<Stuff>;

const makeUp: ReadonlyArray<[part: Part, picture: SurfaceName | TownSurface | null, metres: number, relief: number]> = [
  ["plaster", "wall-plaster-old", 4.5, 0.6],
  ["timber", "wall-timber-frame", 2.9, 1.6],
  ["stone", "stone-blocks", 3.6, 1.6],
  ["red", "roof-tiles-red", 3.4, 1.6],
  ["slate", "roof-slate-blue", 3.4, 1.6],
  ["planks", "planks", 1.8, 1.6],
  ["thatch", "thatch", 2.4, 2.4],
  ["logs", "log", 1.9, 1.6],
  ["shingle", "roof-shingles", 2.6, 2.2],
  ["rock", "rock", 5, 3],
  ["rust", "rust-sheet", 3, 1.6],
  ["concrete", "concrete", 4, 1.2],
  ["cloth", null, 1, 0],
  ["leaves", null, 1, 0],
  ["window", null, 1, 0],
  ["metal", null, 1, 0],
  ["glow", null, 1, 0],
];

/** Leaves and flowers seen from a few steps away. */
function leafPatch(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const c = canvas.getContext("2d");
  if (c) {
    for (let i = 0; i < 150; i++) {
      const [x, y] = [(i * 47.3) % 128, (i * 83.9 + (i % 7) * 11) % 128];
      const light = 120 + ((i * 53) % 110);
      c.save();
      c.translate(x, y);
      c.rotate(i * 2.4);
      c.fillStyle = `rgb(${light},${light},${light})`;
      c.beginPath();
      c.ellipse(0, 0, 9, 4.6, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
  }
  const t = new CanvasTexture(canvas);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Nothing above this height is drawn: that is how a house rises from the ground. */
export interface Cut {
  top: IUniform<number>;
}

/**
 * The materials of the town. All buildings share one set, so the picture card switches rarely;
 * a building that is just rising gets a set with a cut of its own.
 */
export class Paints {
  private readonly made = new Map<Part, MeshStandardMaterial>();
  private readonly pictures: Texture[] = [];
  private shade: MeshDepthMaterial | null = null;
  private constructor(
    private readonly tiles: Map<string, Texture>,
    private readonly shared: { face: Texture; light: Texture; leaves: Texture },
    private lamps: number,
    private readonly light: LampLight,
    private readonly cut: Cut | null,
    /** On a battlefield: where the building is open for the eye. */
    private readonly cuts: IUniform | null = null,
  ) {
    for (const [part, picture, , relief] of makeUp) this.made.set(part, this.make(part, picture, relief));
    if (cut) {
      this.shade = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
      this.shade.onBeforeCompile = (s) => {
        s.uniforms.uTop = cut.top;
        s.vertexShader = s.vertexShader
          .replace("#include <common>", "#include <common>\nvarying float vHigh;")
          .replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\nvHigh = (modelMatrix * vec4(position, 1.0)).y;",
          );
        s.fragmentShader = s.fragmentShader
          .replace("#include <common>", "#include <common>\nvarying float vHigh;\nuniform float uTop;")
          .replace("#include <clipping_planes_fragment>", "if (vHigh > uTop) discard;");
      };
      this.shade.customProgramCacheKey = () => "town-cut-shade";
    }
  }

  /** `only`: one building needs few of the pictures. */
  static async load(
    lamps: number,
    light: LampLight,
    { only, cuts = null }: { only?: Stuff; cuts?: IUniform | null } = {},
  ): Promise<Paints> {
    const needed = makeUp.filter(([part]) => !only || only[part].triangles > 0);
    const names = [...new Set(needed.flatMap(([, picture]) => (picture ? [picture] : [])))];
    const tiles = new Map(await Promise.all(names.map(async (n) => [n, await tile(n)] as const)));
    const shared = { ...windowPictures(), leaves: leafPatch() };
    const paints = new Paints(tiles, shared, lamps, light, null, cuts);
    paints.pictures.push(shared.face, shared.light, shared.leaves);
    return paints;
  }

  /** The same materials, but only up to a height. */
  rising(cut: Cut): Paints {
    return new Paints(this.tiles, this.shared, this.lamps, this.light, cut);
  }

  private make(part: Part, picture: string | null, relief: number): MeshStandardMaterial {
    const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
    if (picture) {
      m.map = this.tiles.get(picture) ?? null;
      m.bumpMap = m.map;
      m.bumpScale = relief;
      if (part === "slate") m.roughness = 0.6;
      if (part === "rust") {
        m.roughness = 0.66;
        m.metalness = 0.25;
      }
      if (part === "thatch") m.roughness = 1;
    } else if (part === "window") {
      m.map = this.shared.face;
      m.emissiveMap = this.shared.light;
      m.emissive = new Color("#ffb868");
      m.emissiveIntensity = this.lamps;
      m.roughness = 0.35;
      m.polygonOffset = true;
      m.polygonOffsetFactor = -1;
    } else if (part === "glow") {
      m.emissive = new Color("#ffffff");
      m.emissiveIntensity = 0.7 + this.lamps * 0.8;
    } else if (part === "cloth") {
      m.side = DoubleSide;
      m.roughness = 0.95;
    } else if (part === "leaves") {
      m.map = this.shared.leaves;
      m.side = DoubleSide;
      m.roughness = 0.9;
    } else {
      m.metalness = 0.85;
      m.roughness = 0.4;
    }
    const { cut, cuts, light } = this;
    m.alphaToCoverage = cuts !== null;
    m.onBeforeCompile = (s) => {
      if (cuts) cutHouses(cuts)(s);
      s.uniforms.uLampMap = light.map;
      s.uniforms.uLampPower = light.power;
      if (cut) s.uniforms.uTop = cut.top;
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWorld;")
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz;",
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>\nvarying vec3 vWorld;\n${cut ? "uniform float uTop;" : ""}\n${lampHead}`,
        )
        .replace("#include <clipping_planes_fragment>", cut ? "if (vWorld.y > uTop) discard;" : "")
        .replace(
          "#include <emissivemap_fragment>",
          // A glowing face shines with its own colour.
          part === "glow"
            ? "totalEmissiveRadiance *= vColor.rgb;"
            : `#include <emissivemap_fragment>\n${lampColor("vWorld")}`,
        );
    };
    m.customProgramCacheKey = () =>
      `town-${part === "glow" ? "glow" : "wall"}-${cut ? "cut" : cuts ? "open" : "whole"}`;
    m.userData.lamps = true;
    return m;
  }

  /** Another hour: windows and lanterns shine more or less. */
  relight(lamps: number): void {
    this.lamps = lamps;
    const [window, glow] = [this.made.get("window"), this.made.get("glow")];
    if (window) window.emissiveIntensity = lamps;
    if (glow) glow.emissiveIntensity = 0.7 + lamps * 0.8;
  }

  /** Meshes out of faces. */
  build(stuff: Stuff): Group {
    const group = new Group();
    for (const [part, , metres] of makeUp) {
      const shape = stuff[part];
      if (shape.triangles === 0) continue;
      const geometry = shape.build();
      if (metres !== 1) {
        const uv = geometry.getAttribute("uv");
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / metres, uv.getY(i) / metres);
      }
      const mesh = new Mesh(geometry, this.made.get(part));
      mesh.castShadow = part !== "window" && part !== "glow";
      mesh.receiveShadow = true;
      if (this.shade) mesh.customDepthMaterial = this.shade;
      group.add(mesh);
    }
    return group;
  }

  /** Dresses meshes made with another set of the same materials. */
  dress(group: Group, from: Paints): void {
    for (const mesh of group.children as Mesh[]) {
      const part = [...from.made.entries()].find(([, m]) => m === mesh.material)?.[0];
      const mine = part && this.made.get(part);
      if (mine) mesh.material = mine;
      mesh.customDepthMaterial = this.shade ?? undefined;
    }
  }

  dispose(): void {
    for (const m of this.made.values()) m.dispose();
    this.shade?.dispose();
    for (const t of this.pictures) t.dispose();
  }
}

/** Frees the shapes of a building; its materials belong to the town. */
export function drop(group: Group): void {
  group.traverse((x) => (x as Mesh).geometry?.dispose());
  group.removeFromParent();
}
