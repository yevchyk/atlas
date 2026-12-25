import { type TileId, tileIds } from "./materials";

/**
 * Detail tiles, drawn by code: small seamless pictures of weave, mail, fur and so on.
 * Red brightens or darkens the material's colour (128 = as is), green mixes in the trim colour
 * (embroidery), blue shifts roughness (128 = as is), alpha is height for close-up relief.
 */

export const tileSize = 128;

type Texel = readonly [light: number, trim: number, rough: number, height: number];
type Painter = (u: number, v: number) => Texel;

const fract = (x: number) => x - Math.floor(x);
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const hash = (x: number, y: number, seed: number) => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Value noise that repeats every `cells` along each side of the tile. */
const noise = (u: number, v: number, cu: number, cv: number, seed: number) => {
  const x = u * cu;
  const y = v * cv;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const w = (n: number, m: number) => ((n % m) + m) % m;
  const h = (i: number, j: number) => hash(w(x0 + i, cu), w(y0 + j, cv), seed);
  const fx = smooth(0, 1, x - x0);
  const fy = smooth(0, 1, y - y0);
  return (h(0, 0) * (1 - fx) + h(1, 0) * fx) * (1 - fy) + (h(0, 1) * (1 - fx) + h(1, 1) * fx) * fy;
};
const cloud = (u: number, v: number, cells: number, seed: number) =>
  noise(u, v, cells, cells, seed) * 0.55 +
  noise(u, v, cells * 2, cells * 2, seed + 1) * 0.3 +
  noise(u, v, cells * 4, cells * 4, seed + 2) * 0.15;

/** Distance to the nearest and second nearest point of a jittered grid of n by m, for cracks and pebbles. */
const cells = (u: number, v: number, n: number, seed: number, m = n) => {
  const x = u * n;
  const y = v * m;
  let d1 = 9;
  let d2 = 9;
  let id = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = Math.floor(x) + i;
      const cy = Math.floor(y) + j;
      const wx = ((cx % n) + n) % n;
      const wy = ((cy % m) + m) % m;
      const d = Math.hypot(cx + 0.15 + 0.7 * hash(wx, wy, seed) - x, cy + 0.15 + 0.7 * hash(wx, wy, seed + 7) - y);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        id = hash(wx, wy, seed + 13);
      } else if (d < d2) d2 = d;
    }
  }
  return { d1, d2, id };
};

/** Overlapping rows, each shifted by half: scales, plates and feathers. */
const shingles = (u: number, v: number, nu: number, nv: number) => {
  const y = v * nv;
  let best = { x: 0, y: 0, id: 0, inside: false };
  for (let k = 0; k <= 1; k++) {
    const row = Math.floor(y) + k;
    const shift = ((row % 2) + 2) % 2 ? 0.5 : 0;
    const x = u * nu + shift;
    const col = Math.floor(x);
    const px = fract(x) * 2 - 1;
    const py = y - row + 1;
    if (py >= 0 && py <= 1.7 && Math.abs(px) <= Math.sqrt(Math.max(0, 1 - Math.max(0, 1.05 - py) ** 2))) {
      best = { x: px, y: py, id: hash(((col % nu) + nu) % nu, ((row % nv) + nv) % nv, 5), inside: true };
      break;
    }
  }
  return best;
};

/** An original stitch chart on a 16×16 grid: a rhombus with a cross, and small corner stars. */
const stitch = [
  "#......##......#",
  "......####......",
  ".....##..##.....",
  "....##.##.##....",
  "...##.#..#.##...",
  "..##.#.##.#.##..",
  ".##.#.####.#.##.",
  "##.#.##..##.#.##",
  "##.#.##..##.#.##",
  ".##.#.####.#.##.",
  "..##.#.##.#.##..",
  "...##.#..#.##...",
  "....##.##.##....",
  ".....##..##.....",
  "......####......",
  "#......##......#",
];

/** One feather, root at v = 0 and tip at v = 1: a quill, slanting barbs and, for an owl, pale bars. */
const feather =
  (bars: number): Painter =>
  (u, v) => {
    const x = Math.abs(u * 2 - 1);
    const quill = 1 - smooth(0.02, 0.09, x);
    const barb = 0.5 + 0.5 * Math.sin((v * 13 + x * 4) * TAU);
    const edge = smooth(0, 0.35, 1 - x);
    const mottle = noise(u, v, 6, 14, 121) - 0.5;
    const bar = bars * smooth(0.0, 0.55, Math.sin((v * 5 + x * 0.35 + mottle * 0.4) * TAU));
    return [
      52 + edge * 50 + barb * 16 + quill * 46 + mottle * 40,
      bar * 200,
      145,
      80 + edge * 60 + barb * 24 + quill * 80,
    ];
  };

/** Long plates between deep wandering furrows, each plate split again by fine fibres. Moss is in the trim colour. */
const bark =
  (mossy: number): Painter =>
  (u, v) => {
    const bend = (noise(u, v, 3, 2, 51) - 0.5) * 0.3 + (noise(u, v, 7, 5, 54) - 0.5) * 0.09;
    const c = cells(u + bend, v, 6, 55, 2);
    const furrow = smooth(0.03, 0.3, c.d2 - c.d1);
    const fibre = noise(u + bend, v, 34, 4, 52);
    const moss = mossy * smooth(0.56, 0.78, cloud(u, v, 3, 53));
    return [
      26 + furrow * 52 + fibre * 46 + (c.id - 0.5) * 30 + moss * 14,
      moss * 170,
      165,
      30 + furrow * 130 + fibre * 60,
    ];
  };

const painters: Record<TileId, Painter> = {
  plain: (u, v) => {
    const n = cloud(u, v, 4, 1) - 0.5;
    return [128 + n * 40, 0, 128, 128];
  },
  weave: (u, v) => {
    const over = (Math.floor(u * 32) + Math.floor(v * 32)) % 2 === 0;
    const a = fract(u * 32) - 0.5;
    const b = fract(v * 32) - 0.5;
    const thread = over ? 1 - 2.2 * b * b : 1 - 2.2 * a * a;
    const fold = cloud(u, v, 3, 21) - 0.5;
    const h = thread * (over ? 1 : 0.86);
    return [108 + h * 18 + fold * 72, 0, 140, 60 + h * 120];
  },
  embroidery: (u, v) => {
    const x = Math.floor(fract(u * 2) * 16);
    const y = Math.floor(fract(v * 2) * 16);
    const on = stitch[y]?.[x] === "#";
    const a = fract(u * 32) - 0.5;
    const b = fract(v * 32) - 0.5;
    const cross = on ? 1 - 1.3 * Math.min(Math.abs(a - b), Math.abs(a + b)) : 1 - (a * a + b * b);
    return [96 + cross * 36, on ? 235 : 0, 135, on ? 170 : 110];
  },
  leather: (u, v) => {
    const c = cells(u, v, 13, 3);
    const crack = smooth(0.02, 0.16, c.d2 - c.d1);
    const wear = cloud(u, v, 3, 31) - 0.5;
    return [86 + crack * 42 + wear * 70, 0, 118 + wear * 50, 80 + crack * 90];
  },
  mail: (u, v) => {
    const n = 14;
    let light = 34;
    let height = 20;
    for (let k = 0; k < 2; k++) {
      const x = fract(u * n + (k ? 0.5 : 0)) - 0.5;
      const y = fract(v * n + (k ? 0.5 : 0)) - 0.5;
      const ring = 1 - smooth(0.06, 0.17, Math.abs(Math.hypot(x, y) - 0.34));
      const lit = 0.55 + 0.75 * (0.5 - y) * (k ? 1 : 0.92);
      if (ring * lit * 190 > light) {
        light = ring * lit * 190;
        height = 80 + ring * 150;
      }
    }
    return [light, 0, 128, height];
  },
  lamellar: (u, v) => {
    const row = Math.floor(v * 6);
    const x = fract(u * 12 + (row % 2) * 0.5);
    const y = fract(v * 6);
    const edge = smooth(0, 0.09, x) * smooth(0, 0.09, 1 - x) * smooth(0, 0.07, y) * smooth(0, 0.2, 1 - y);
    const curve = 1 - (x * 2 - 1) ** 2 * 0.35;
    const lace = Math.hypot((x - 0.5) * 0.6, y - 0.2) < 0.06 || Math.hypot((x - 0.5) * 0.6, y - 0.75) < 0.06;
    const id = hash(Math.floor(u * 12 + (row % 2) * 0.5) % 12, row, 9) - 0.5;
    if (lace) return [120, 200, 170, 120];
    return [22 + edge * 112 * curve * (0.72 + 0.42 * y) + id * 22, 0, 128, 40 + edge * 170];
  },
  fur: (u, v) => {
    const bend = noise(u, v, 4, 3, 41) * 0.05;
    const a = noise(u + bend, v, 48, 5, 42);
    const b = noise(u - bend, v, 26, 4, 43);
    const tuft = noise(u, v, 7, 5, 44);
    const l = a * 0.45 + b * 0.35 + tuft * 0.4;
    return [58 + l * 122, 0, 140, 60 + l * 140];
  },
  scales: (u, v) => {
    const s = shingles(u, v, 9, 11);
    const rim = Math.max(0, 1 - Math.hypot(s.x * 0.95, Math.max(0, s.y - 0.5) * 0.85));
    const shade = 0.35 + 0.65 * smooth(0, 0.42, rim);
    const keel = 1 - smooth(0, 0.16, Math.abs(s.x));
    return [46 + shade * 84 + keel * 18 + (s.id - 0.5) * 34, 0, 100, 50 + shade * 150];
  },
  bark: bark(0),
  "mossy-bark": bark(1),
  plume: feather(0),
  owl: feather(1),
  moss: (u, v) => {
    const c = cells(u, v, 9, 131);
    const clump = 1 - smooth(0, 0.75, c.d1);
    const thread = noise(u, v, 40, 22, 132);
    const wet = cloud(u, v, 3, 133) - 0.5;
    return [40 + clump * 58 + thread * 52 + wet * 50 + (c.id - 0.5) * 30, 0, 175, 40 + clump * 120 + thread * 70];
  },
  stone: (u, v) => {
    const c = cells(u, v, 5, 61);
    const crack = smooth(0.0, 0.1, c.d2 - c.d1);
    const grain = cloud(u, v, 9, 62);
    const moss = smooth(0.62, 0.78, cloud(u, v, 3, 63));
    return [42 + crack * 52 + grain * 62 + (c.id - 0.5) * 34, moss * 150, 165, 30 + crack * 120 + grain * 80];
  },
  feathers: (u, v) => {
    const s = shingles(u, v, 6, 7);
    const quill = 1 - smooth(0.02, 0.1, Math.abs(s.x));
    const barb = 0.5 + 0.5 * Math.sin((Math.abs(s.x) * 5 + s.y * 9) * 5);
    const rim = smooth(0, 0.3, 1 - Math.hypot(s.x, Math.max(0, s.y - 0.55)));
    return [44 + rim * 66 + barb * 16 + quill * 30 + (s.id - 0.5) * 32, 0, 135, 60 + rim * 130];
  },
  wood: (u, v) => {
    const bend = noise(u, v, 2, 3, 71) * 0.22;
    const ring = 0.5 + 0.5 * Math.sin((u + bend) * TAU * 6);
    const fibre = noise(u, v, 42, 4, 72);
    return [72 + ring * 38 + fibre * 40, 0, 140, 90 + ring * 60];
  },
  membrane: (u, v) => {
    const a = Math.abs(noise(u, v, 5, 3, 81) - 0.5);
    const b = Math.abs(noise(u, v, 11, 7, 82) - 0.5);
    const vein = Math.max(1 - smooth(0.0, 0.05, a), 0.6 * (1 - smooth(0.0, 0.05, b)));
    const n = cloud(u, v, 4, 83) - 0.5;
    return [124 + n * 60 - vein * 46, 0, 110, 120 + vein * 90];
  },
  steel: (u, v) => {
    const brushed = noise(u, v, 5, 60, 91);
    const dent = cloud(u, v, 5, 92) - 0.5;
    const scratch = smooth(0.86, 0.95, noise(u, v, 3, 44, 93));
    return [104 + brushed * 34 + dent * 44 + scratch * 40, 0, 110 + dent * 90, 128 + dent * 80];
  },
  hair: (u, v) => {
    const bend = noise(u, v, 3, 2, 101) * 0.06;
    const a = noise(u + bend, v, 60, 3, 102);
    const b = noise(u + bend, v, 22, 2, 103);
    const l = a * 0.55 + b * 0.6;
    return [54 + l * 124, 0, 110, 60 + l * 130];
  },
  skin: (u, v) => {
    const n = cloud(u, v, 5, 111) - 0.5;
    const pore = noise(u, v, 60, 60, 112) - 0.5;
    return [128 + n * 34 + pore * 10, 0, 128, 128 + pore * 40];
  },
};

const TAU = Math.PI * 2;

/** All tiles one after another, ready for a texture array. */
export function drawTiles(): Uint8Array<ArrayBuffer> {
  const layer = tileSize * tileSize * 4;
  const out = new Uint8Array(new ArrayBuffer(layer * tileIds.length));
  tileIds.forEach((id, k) => {
    const paint = painters[id];
    for (let y = 0; y < tileSize; y++) {
      for (let x = 0; x < tileSize; x++) {
        const texel = paint((x + 0.5) / tileSize, (y + 0.5) / tileSize);
        const at = layer * k + (y * tileSize + x) * 4;
        for (let c = 0; c < 4; c++) out[at + c] = Math.min(255, Math.max(0, Math.round(texel[c] as number)));
      }
    }
  });
  return out;
}
