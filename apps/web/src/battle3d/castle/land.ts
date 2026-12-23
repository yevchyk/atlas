import type { FieldMap } from "@atlas/shared";
import { drawLand } from "../MiniMap";

/** The same painted surfaces the battle has, seen from straight above. */
const files = import.meta.glob("../art/textures/{grass,cobbles,dirt-road,roof-tiles-red,roof-slate-blue}.webp", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;
const names = ["grass", "cobbles", "dirt-road", "roof-tiles-red", "roof-slate-blue"] as const;
type Name = (typeof names)[number];
export type Paints = Record<Name, HTMLImageElement>;

let ready: Promise<Paints> | null = null;
export function loadPaints(): Promise<Paints> {
  ready ??= Promise.all(
    names.map(async (name) => {
      const picture = new Image();
      picture.src = Object.entries(files).find(([path]) => path.endsWith(`/${name}.webp`))?.[1] ?? "";
      await picture.decode();
      return [name, picture] as const;
    }),
  ).then((all) => Object.fromEntries(all) as Paints);
  // Without a connection now, perhaps with one later.
  ready.catch(() => {
    ready = null;
  });
  return ready;
}

/** Metres one picture covers. Larger than in the battle: from this high small stones would only shimmer. */
const covers: Record<Name, number> = {
  grass: 26,
  cobbles: 13,
  "dirt-road": 14,
  "roof-tiles-red": 9,
  "roof-slate-blue": 9,
};
const leaves = ["#5d6a35", "#6d7539", "#87702f", "#9a6230", "#4b5b36"];

/** The land around a castle as a painter would do it: roofs with two slopes, long shadows, a river with banks. */
export function paintLand(
  map: FieldMap,
  pixels: number,
  window: { x: number; y: number; size: number },
  paints: Paints | null,
): HTMLCanvasElement {
  if (!paints) return drawLand(map, pixels, window);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = pixels;
  const c = canvas.getContext("2d");
  if (!c) return canvas;
  const k = pixels / window.size;
  const metre = 100 * k;
  const x = (v: number) => (v - window.x) * k;
  const y = (v: number) => (v - window.y) * k;
  const paint = (name: Name): CanvasPattern | string => {
    const side = Math.max(8, Math.round(covers[name] * metre));
    const tile = document.createElement("canvas");
    tile.width = tile.height = side;
    const t = tile.getContext("2d");
    if (!t) return "#4a5440";
    t.imageSmoothingQuality = "high";
    t.drawImage(paints[name], 0, 0, side, side);
    return c.createPattern(tile, "repeat") ?? "#4a5440";
  };
  const trace = (flat: readonly number[], dx = 0, dy = 0) => {
    c.beginPath();
    for (let i = 0; i + 1 < flat.length; i += 2) c.lineTo(x(flat[i] as number) + dx, y(flat[i + 1] as number) + dy);
  };
  const line = (style: string | CanvasPattern, width: number) => {
    c.strokeStyle = style;
    c.lineWidth = width;
    c.stroke();
  };
  c.lineCap = c.lineJoin = "round";

  c.fillStyle = paint("grass");
  c.fillRect(0, 0, pixels, pixels);
  c.fillStyle = "rgba(38,58,26,0.34)";
  for (const p of map.parks) {
    trace(p);
    c.fill();
  }

  const [stones, earth] = [paint("cobbles"), paint("dirt-road")];
  const ways = [...map.streets].sort((a, b) => a.width - b.width);
  for (const s of ways) {
    trace(s.line);
    line("rgba(34,26,18,0.42)", s.width * k + 1.6 * metre);
  }
  for (const p of map.squares) {
    trace(p);
    c.fillStyle = stones;
    c.fill();
  }
  for (const s of ways) {
    trace(s.line);
    line(s.kind === "path" ? earth : stones, Math.max(2, s.width * k));
  }

  for (const p of map.water) {
    trace(p);
    c.closePath();
    line("rgba(46,36,24,0.72)", 2.6 * metre);
    c.save();
    c.clip();
    c.fillStyle = "#1d4450";
    c.fill();
    line("rgba(150,205,212,0.1)", 3 * metre);
    line("rgba(190,226,226,0.2)", 0.9 * metre);
    c.restore();
  }
  for (const b of map.bridges) {
    trace(b.line);
    c.lineCap = "butt";
    line("#3a2a1b", b.width * k + 0.8 * metre);
    c.setLineDash([0.75 * metre, 0.2 * metre]);
    line("#8a6a45", b.width * k);
    c.setLineDash([]);
    c.lineCap = "round";
  }

  // The sun stands low in the south-west: shadows fall up and to the right.
  const [sx, sy] = [0.42, -0.34];
  c.fillStyle = "rgba(8,12,14,0.42)";
  for (const b of map.buildings) {
    const long = Math.min(14, b.height / 10) * metre;
    for (const part of [0.25, 0.5, 0.75, 1]) {
      trace(b.outline, sx * long * part, sy * long * part);
      c.globalAlpha = 0.45;
      c.fill();
    }
  }
  c.globalAlpha = 1;
  const roofs = [paint("roof-tiles-red"), paint("roof-slate-blue")] as const;
  for (const [i, b] of map.buildings.entries()) {
    roof(
      c,
      b.outline.map((v, j) => (j % 2 ? y(v) : x(v))),
      roofs[i % 3 === 1 ? 1 : 0],
    );
  }

  for (let i = 0; i + 1 < map.trees.length; i += 2) {
    const [tx, ty] = [x(map.trees[i] as number), y(map.trees[i + 1] as number)];
    const r = (1.9 + ((i * 7) % 10) / 9) * metre;
    if (tx < -r || ty < -r || tx > pixels + r || ty > pixels + r) continue;
    c.fillStyle = "rgba(8,12,14,0.4)";
    c.beginPath();
    c.arc(tx + r * 0.7, ty - r * 0.55, r, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = leaves[(i / 2) % leaves.length] as string;
    c.beginPath();
    c.arc(tx, ty, r, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "rgba(236,214,150,0.2)";
    c.beginPath();
    c.arc(tx - r * 0.28, ty + r * 0.26, r * 0.55, 0, Math.PI * 2);
    c.fill();
  }
  return canvas;
}

/** A roof with a ridge along its longer side: one slope in the sun, the other in shade. */
function roof(c: CanvasRenderingContext2D, flat: readonly number[], paint: string | CanvasPattern): void {
  let [best, ax, ay] = [0, 1, 0];
  for (let i = 0; i < flat.length; i += 2) {
    const j = (i + 2) % flat.length;
    const [dx, dy] = [(flat[j] as number) - (flat[i] as number), (flat[j + 1] as number) - (flat[i + 1] as number)];
    const long = Math.hypot(dx, dy);
    if (long > best) [best, ax, ay] = [long, dx / long, dy / long];
  }
  // Across the ridge, towards the sun.
  let [nx, ny] = [-ay, ax];
  if (nx * -0.42 + ny * 0.34 < 0) [nx, ny] = [-nx, -ny];
  let [low, high] = [Infinity, -Infinity];
  for (let i = 0; i < flat.length; i += 2) {
    const at = (flat[i] as number) * nx + (flat[i + 1] as number) * ny;
    [low, high] = [Math.min(low, at), Math.max(high, at)];
  }
  c.beginPath();
  for (let i = 0; i < flat.length; i += 2) c.lineTo(flat[i] as number, flat[i + 1] as number);
  c.closePath();
  c.fillStyle = paint;
  c.fill();
  const light = c.createLinearGradient(nx * low, ny * low, nx * high, ny * high);
  light.addColorStop(0, "rgba(8,12,16,0.6)");
  light.addColorStop(0.49, "rgba(8,12,16,0.36)");
  light.addColorStop(0.5, "rgba(255,226,170,0.26)");
  light.addColorStop(1, "rgba(20,16,12,0.12)");
  c.fillStyle = light;
  c.fill();
  c.strokeStyle = "rgba(10,12,12,0.7)";
  c.lineWidth = 1.5;
  c.stroke();
}
