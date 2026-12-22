import { createRng } from "@atlas/shared";
import {
  CanvasTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
} from "three";

/**
 * Surfaces of the city. Painted textures from art/textures replace the drawn ones by name
 * as soon as they exist; until then everything here is made by code.
 */
export const surfaceNames = [
  "grass",
  "meadow-dry",
  "cobbles",
  "dirt-road",
  "roof-tiles-red",
  "roof-slate-blue",
  "wall-plaster-old",
  "wall-timber-frame",
  "stone-blocks",
  "planks",
] as const;
export type SurfaceName = (typeof surfaceNames)[number];

const painted = import.meta.glob("./art/textures/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;
const paintedUrl = (name: SurfaceName) => Object.entries(painted).find(([path]) => path.endsWith(`/${name}.webp`))?.[1];

const side = 256;
type Rgb = readonly [number, number, number];

/** Noise that repeats every `period` cells, 0..1. */
export function noiseField(seed: number, period: number): (x: number, y: number) => number {
  const rng = createRng(seed);
  const grid = Float32Array.from({ length: period * period }, () => rng.int(0, 1023) / 1023);
  const wrap = (i: number) => ((i % period) + period) % period;
  const at = (x: number, y: number) => grid[wrap(y) * period + wrap(x)] as number;
  return (x, y) => {
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - x0, y - y0];
    const [sx, sy] = [fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)];
    const top = at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx;
    const low = at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx;
    return top * (1 - sy) + low * sy;
  };
}

/** Several layers of noise over a tile, 0..1. `u, v` run 0..1 across it. */
function layered(seed: number, first: number, layers: number): (u: number, v: number) => number {
  const fields = Array.from({ length: layers }, (_, i) => ({
    f: noiseField(seed + i * 101, first * 2 ** i),
    n: first * 2 ** i,
  }));
  return (u, v) => {
    let [sum, weight, total] = [0, 1, 0];
    for (const { f, n } of fields) {
      sum += f(u * n, v * n) * weight;
      total += weight;
      weight *= 0.6;
    }
    return sum / total;
  };
}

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
      data[i] = Math.max(0, Math.min(255, c[0]));
      data[i + 1] = Math.max(0, Math.min(255, c[1]));
      data[i + 2] = Math.max(0, Math.min(255, c[2]));
      data[i + 3] = 255;
    }
  }
  const texture = new DataTexture(data, side, side, RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

/** Stones of uneven size packed over a tile: distance to the nearest and second middle, and its number. */
function stones(seed: number, across: number, squareness: number) {
  const rng = createRng(seed);
  const spots = Array.from({ length: across * across }, () => ({
    x: 0.5 + (rng.int(0, 999) / 1000 - 0.5) * (1 - squareness),
    y: 0.5 + (rng.int(0, 999) / 1000 - 0.5) * (1 - squareness),
    shade: rng.int(0, 999) / 1000,
  }));
  return (u: number, v: number) => {
    const [px, py] = [u * across, v * across];
    const [cx, cy] = [Math.floor(px), Math.floor(py)];
    let [first, second, shade] = [9, 9, 0];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const [gx, gy] = [cx + dx, cy + dy];
        const row = ((gy % across) + across) % across;
        const s = spots[row * across + (((gx % across) + across) % across)];
        if (!s) continue;
        const shift = row % 2 ? 0.5 : 0;
        const ox = gx + s.x + shift * squareness - px;
        const oy = gy + s.y - py;
        const d = Math.max(Math.abs(ox), Math.abs(oy)) * squareness + Math.hypot(ox, oy) * (1 - squareness);
        if (d < first) {
          second = first;
          first = d;
          shade = s.shade;
        } else if (d < second) second = d;
      }
    }
    return { first, gap: second - first, shade };
  };
}

function grassTile(seed: number, dark: Rgb, light: Rgb, straw: Rgb, dry: number) {
  const body = layered(seed, 6, 4);
  const blades = noiseField(seed + 7, 96);
  const tufts = noiseField(seed + 9, 22);
  return draw((u, v) => {
    const wave = body(u, v);
    const blade = blades(u * 96 + v * 24, v * 48 + wave * 3);
    const tuft = tufts(u * 22, v * 22);
    const base = mix(dark, light, wave * 0.55 + blade * 0.55 - 0.05);
    return mix(base, straw, step(0.62 - dry, 0.95 - dry, tuft * 0.6 + blade * 0.4));
  });
}

const drawers: Record<SurfaceName, () => Texture> = {
  grass: () => grassTile(11, [58, 66, 34], [116, 122, 66], [138, 126, 78], 0),
  "meadow-dry": () => grassTile(23, [84, 78, 46], [142, 128, 80], [166, 146, 96], 0.18),
  "dirt-road": () => {
    const body = layered(31, 5, 5);
    const grit = stones(33, 40, 0);
    return draw((u, v) => {
      const g = grit(u, v);
      const base = mix([96, 80, 60], [148, 126, 96], body(u, v));
      return g.shade > 0.72 ? mix(base, [158, 146, 124], (1 - step(0.18, 0.34, g.first)) * 0.7) : base;
    });
  },
  cobbles: () => {
    const cell = stones(41, 18, 0.35);
    const body = layered(43, 4, 4);
    return draw((u, v) => {
      const s = cell(u, v);
      const top = mix([104, 98, 90], [150, 140, 124], s.shade * 0.8 + body(u, v) * 0.3);
      const joint = step(0.05, 0.2, s.gap);
      return mix([52, 48, 40], mix(top, [178, 170, 152], (1 - step(0, 0.42, s.first)) * 0.28), joint);
    });
  },
  "stone-blocks": () => {
    const cell = stones(51, 7, 0.86);
    const body = layered(53, 6, 5);
    return draw((u, v) => {
      const s = cell(u, v);
      const top = mix([164, 158, 148], [232, 226, 212], s.shade * 0.6 + body(u, v) * 0.5);
      return mix([112, 104, 94], top, step(0.02, 0.09, s.gap));
    });
  },
  "wall-plaster-old": () => {
    const body = layered(61, 4, 5);
    const spots = layered(63, 3, 4);
    return draw((u, v) => {
      const base = mix([196, 188, 172], [228, 222, 208], body(u, v));
      const worn = step(0.62, 0.7, spots(u, v));
      const brick = Math.floor(v * 24) % 2 ? u * 12 : u * 12 + 0.5;
      const joint = Math.min(brick % 1, (v * 24) % 1) < 0.14 ? 0.62 : 1;
      return mix(base, [168 * joint, 118 * joint, 92 * joint], worn * 0.55);
    });
  },
  "wall-timber-frame": () => {
    const body = layered(71, 4, 5);
    const grain = noiseField(73, 64);
    return draw((u, v) => {
      const plaster = mix([198, 188, 166], [226, 216, 196], body(u, v));
      const wave = (body(v, u) - 0.5) * 0.02;
      const near = (p: number, q: number, w: number) => Math.abs(((((p - q + 0.5) % 1) + 1) % 1) - 0.5) < w;
      const post = near(u + wave, 0, 0.05) || near(u + wave, 0.5, 0.035);
      const rail = near(v + wave, 0, 0.055) || near(v + wave, 0.52, 0.035);
      const brace =
        u < 0.5 ? Math.abs(u * 2 - v / 0.52) < 0.08 && v < 0.52 : Math.abs((1 - u) * 2 - v / 0.52) < 0.08 && v < 0.52;
      if (!post && !rail && !brace) return plaster;
      const g = post ? grain(u * 64, v * 6) : grain(v * 64, u * 6);
      return mix([62, 44, 30], [98, 72, 50], g);
    });
  },
  planks: () => {
    const grain = noiseField(83, 64);
    const body = layered(81, 4, 4);
    return draw((u, v) => {
      const row = Math.floor(v * 8);
      const edge = (v * 8) % 1;
      const seam = edge < 0.06 || edge > 0.96 || (u * 2 + row * 0.37) % 1 < 0.012;
      const c = mix([142, 122, 100], [226, 206, 178], grain(u * 7 + row * 3, v * 64) * 0.7 + body(u, v) * 0.3);
      return seam ? [70, 56, 44] : mix(c, [190, 184, 170], ((row * 37) % 10) / 30);
    });
  },
  "roof-tiles-red": () => roofTile(91, [112, 52, 38], [176, 92, 62], [96, 84, 54], 12, true),
  "roof-slate-blue": () => roofTile(95, [54, 64, 78], [104, 118, 132], [92, 96, 78], 12, false),
};

/** Overlapping rows: light at the lower edge of a tile, a shadow under it, moss here and there. */
function roofTile(seed: number, dark: Rgb, light: Rgb, moss: Rgb, rows: number, rounded: boolean): Texture {
  const rng = createRng(seed);
  const shades = Array.from({ length: rows * rows }, () => rng.int(0, 99) / 100);
  const body = layered(seed + 1, 4, 4);
  return draw((u, v) => {
    const row = Math.floor(v * rows);
    const along = u * rows + (row % 2 ? 0.5 : 0);
    const column = Math.floor(along) % rows;
    const [fx, fy] = [along % 1, (v * rows) % 1];
    const shade = shades[row * rows + column] as number;
    const curve = rounded ? Math.sin(fx * Math.PI) : 1;
    // `v` grows up the roof: the lower edge of every row lies over the one below.
    const lit = 0.45 + 0.45 * shade + 0.25 * (1 - fy) * curve;
    const seam = fx < 0.07 || fx > 0.93 ? 0.72 : 1;
    const under = fy > 0.86 ? 0.55 : 1;
    const c = mix(dark, light, lit);
    const m = step(0.6, 0.78, body(u, v)) * 0.5;
    return mix([c[0] * seam * under, c[1] * seam * under, c[2] * seam * under], moss, m);
  });
}

function repeat(texture: Texture): Texture {
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

const ready = new Map<SurfaceName, Promise<Texture>>();

/** A tile by name. Shared by every scene and kept for the life of the page. */
export function surface(name: SurfaceName): Promise<Texture> {
  const known = ready.get(name);
  if (known) return known;
  const url = paintedUrl(name);
  const made = url
    ? new TextureLoader()
        .loadAsync(url)
        .catch(() => drawers[name]())
        .then(repeat)
    : Promise.resolve(repeat(drawers[name]()));
  ready.set(name, made);
  return made;
}

/** A window that repeats on every wall: frame, bars, dark glass; the light behind it is another picture. */
export function windowPictures(): { face: Texture; light: Texture } {
  const w = 128;
  const h = 128;
  const make = (paint: (c: CanvasRenderingContext2D) => void) => {
    const canvas = document.createElement("canvas");
    canvas.width = w * 2;
    canvas.height = h;
    const context = canvas.getContext("2d");
    if (context) paint(context);
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const panes: Array<[number, number, number, number]> = [
    [26, 34, 34, 34],
    [68, 34, 34, 34],
    [26, 74, 34, 42],
    [68, 74, 34, 42],
  ];
  const face = make((c) => {
    for (const lit of [0, 1]) {
      c.save();
      c.translate(lit * w, 0);
      // Stone surround, then a wooden frame, then glass.
      c.fillStyle = "#b9ab8f";
      c.fillRect(0, 0, w, h);
      c.fillStyle = "#94876d";
      c.fillRect(4, 118, w - 8, 10);
      c.fillStyle = "#d3c7ab";
      c.fillRect(8, 4, w - 16, 12);
      c.fillStyle = "#4a3524";
      c.fillRect(16, 22, w - 32, h - 28);
      const glass = c.createLinearGradient(0, 30, 0, 118);
      if (lit) {
        glass.addColorStop(0, "#d79a4a");
        glass.addColorStop(1, "#f0c67a");
      } else {
        glass.addColorStop(0, "#5c7180");
        glass.addColorStop(0.5, "#2c3a44");
        glass.addColorStop(1, "#1c262e");
      }
      c.fillStyle = glass;
      for (const p of panes) c.fillRect(...p);
      c.restore();
    }
  });
  const light = make((c) => {
    c.fillStyle = "#000";
    c.fillRect(0, 0, w * 2, h);
    c.fillStyle = "#ffb45a";
    for (const [x, y, pw, ph] of panes) c.fillRect(w + x, y, pw, ph);
  });
  return { face, light };
}
