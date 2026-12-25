import { cellAt, type FieldGrid, ground, solid } from "@atlas/battle/field";
import type { FieldMap } from "@atlas/shared";
import { treePlaces } from "../trees";
import type { View } from "./draw";
import type { Ground, Lying, Paints, Sprites } from "./pictures";

/** Metres one picture covers. Larger than in the battle: from this high small stones would only shimmer. */
const covers: Record<Ground, number> = {
  grass: 26,
  cobbles: 15,
  "dirt-road": 14,
  "roof-tiles-red": 8,
  "roof-slate-blue": 8,
};
/** Until a picture is here, or without it. */
const plain: Record<Ground, string> = {
  grass: "#55633a",
  cobbles: "#77705f",
  "dirt-road": "#6b5a45",
  "roof-tiles-red": "#7a4634",
  "roof-slate-blue": "#46505c",
};
const crowns = ["tree-linden", "tree-oak", "tree-maple", "tree-linden"] as const;
const bushes = ["bush-hazel", "bush-rose"] as const;
/** The sun stands in the north-west, as on every piece of the fort. */
const [SUN_X, SUN_Y] = [0.42, 0.34];
/** So much of the height of a house is seen as its southern wall. */
const TILT = 0.3;

/** A number from 0 to 1 that belongs to this place for good. */
const chance = (a: number, b: number): number => {
  const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * The land around a castle as a painter would do it: houses with their walls, long shadows, a river with banks.
 * The trees are those of the battle; `yard` is the part, in centimetres around the keep, that stays free of them.
 */
export function paintLand(
  { map, grid, keep, yard }: { map: FieldMap; grid: FieldGrid; keep: { x: number; y: number }; yard: number },
  view: View,
  paints: Paints,
  sprites: Sprites,
): HTMLCanvasElement {
  const { width, height, k } = view;
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [width, height];
  const c = canvas.getContext("2d");
  if (!c) return canvas;
  const metre = 100 * k;
  const x = (v: number) => (v - view.x) * k;
  const y = (v: number) => (v - view.y) * k;
  const paint = (name: Ground): CanvasPattern | string => {
    const picture = paints[name];
    const side = Math.max(8, Math.round(covers[name] * metre));
    const tile = document.createElement("canvas");
    tile.width = tile.height = side;
    const t = tile.getContext("2d");
    if (!t || !picture) return plain[name];
    t.imageSmoothingQuality = "high";
    t.drawImage(picture, 0, 0, side, side);
    return c.createPattern(tile, "repeat") ?? plain[name];
  };
  const trace = (flat: readonly number[], dx = 0, dy = 0) => {
    c.beginPath();
    for (let i = 0; i + 1 < flat.length; i += 2) c.lineTo(x(flat[i] as number) + dx, y(flat[i + 1] as number) + dy);
  };
  const line = (style: string | CanvasPattern, wide: number) => {
    c.strokeStyle = style;
    c.lineWidth = wide;
    c.stroke();
  };
  /** Something from the sheet with its middle here, `size` metres wide. */
  const lay = (name: Lying, px: number, py: number, size: number, alpha = 1) => {
    const picture = sprites[name];
    const w = size * metre;
    if (!picture || px < -w || py < -w || px > width + w || py > height + w) return;
    const h = (w * picture.naturalHeight) / picture.naturalWidth;
    c.globalAlpha = alpha;
    c.drawImage(picture, px - w / 2, py - h / 2, w, h);
    c.globalAlpha = 1;
  };
  c.lineCap = c.lineJoin = "round";
  c.imageSmoothingQuality = "high";

  c.fillStyle = paint("grass");
  c.fillRect(0, 0, width, height);
  // The grass is not the same everywhere: a square of land has its own lie, whatever part of it is seen.
  const patch = 900;
  for (let gx = Math.floor(view.x / patch); gx * patch < view.x + width / k; gx++) {
    for (let gy = Math.floor(view.y / patch); gy * patch < view.y + height / k; gy++) {
      const [px, py] = [x((gx + chance(gx, gy)) * patch), y((gy + chance(gy, gx + 7)) * patch)];
      const kind = chance(gx + 3, gy + 11);
      if (kind < 0.08) lay("earth", px, py, 3.4 + kind * 12, 0.7);
      else if (kind < 0.15) lay("puddle", px, py, 2.6 + kind * 6, 0.75);
      else {
        const r = (3 + kind * 4) * metre;
        const shade = c.createRadialGradient(px, py, 0, px, py, r);
        shade.addColorStop(0, kind < 0.7 ? "rgba(24,34,16,0.24)" : "rgba(196,186,112,0.13)");
        shade.addColorStop(1, "rgba(24,34,16,0)");
        c.fillStyle = shade;
        c.fillRect(px - r, py - r, r * 2, r * 2);
      }
    }
  }
  c.fillStyle = "rgba(38,58,26,0.3)";
  for (const p of map.parks) {
    trace(p);
    c.fill();
  }

  const [stones, earth] = [paint("cobbles"), paint("dirt-road")];
  const ways = [...map.streets].sort((a, b) => a.width - b.width);
  for (const s of ways) {
    trace(s.line);
    line("rgba(52,42,28,0.5)", s.width * k + 1.5 * metre);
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
    line("rgba(74,58,38,0.85)", 2.6 * metre);
    c.save();
    c.clip();
    c.fillStyle = "#2f4c5b";
    c.fill();
    line("rgba(12,24,30,0.4)", 3.4 * metre);
    line("rgba(190,226,226,0.22)", 0.7 * metre);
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

  // Shadows of all houses lie under all houses.
  c.fillStyle = "rgba(8,12,10,0.3)";
  for (const b of map.buildings) {
    const long = Math.min(11, b.height / 10) * metre;
    for (const part of [0.35, 0.7, 1]) {
      trace(b.outline, SUN_X * long * part, SUN_Y * long * part);
      c.fill();
    }
  }
  const roofs = [paint("roof-tiles-red"), paint("roof-slate-blue")] as const;
  const south = (b: FieldMap["buildings"][number]) => Math.max(...b.outline.filter((_, i) => i % 2 === 1));
  const things: Array<{ foot: number; draw: () => void }> = map.buildings.map((b, i) => ({
    foot: south(b),
    draw: () => {
      const up = Math.min(9, b.height / 10) * TILT * metre;
      const ground = b.outline.map((v, j) => (j % 2 ? y(v) : x(v)));
      walls(c, ground, up);
      roof(
        c,
        ground.map((v, j) => (j % 2 ? v - up : v)),
        roofs[i % 3 === 1 ? 1 : 0],
        metre,
      );
    },
  }));
  const free = (px: number, py: number, reach: number) => {
    const cell = cellAt(grid, { x: px, y: py });
    const kind = grid.ground[cell];
    if (solid(grid, cell) || kind === ground.street || kind === ground.bridge) return false;
    return (grid.room[cell] as number) >= reach && Math.hypot(px - keep.x, py - keep.y) > 1650;
  };
  for (const [i, tree] of treePlaces(map, free, 1).entries()) {
    const [ax, ay] = [tree.x * 100 + map.size / 2, tree.z * 100 + map.size / 2];
    if (Math.max(Math.abs(ax - keep.x), Math.abs(ay - keep.y)) < yard) continue;
    const size = (tree.kind === "spruce" ? 5.4 : 7) * tree.scale;
    const kind = tree.kind === "spruce" ? "tree-spruce" : (crowns[Math.floor(chance(ay, ax) * 4)] as Lying);
    things.push({
      foot: ay + size * 40,
      draw: () => {
        const [tx, ty] = [x(ax), y(ay)];
        const r = (size / 2) * metre;
        if (chance(ax, ay + 3) < 0.5) lay("leaves", tx + r * 0.2, ty + r * 0.5, size * 1.15, 0.7);
        c.fillStyle = "rgba(8,12,10,0.36)";
        c.beginPath();
        c.ellipse(tx + r * 0.42, ty + r * 0.42, r * 0.86, r * 0.76, 0, 0, Math.PI * 2);
        c.fill();
        lay(kind, tx, ty, size);
        if (chance(ax + 5, ay) < 0.4) lay(bushes[i % 4 ? 0 : 1] as Lying, tx - r * 1.05, ty + r * 0.75, size * 0.42);
      },
    });
  }
  for (const thing of things.sort((a, b) => a.foot - b.foot)) thing.draw();
  return canvas;
}

/** The sides of a house that look to the south, with timber along their edges. */
function walls(c: CanvasRenderingContext2D, flat: readonly number[], up: number): void {
  // Which way round the outline goes tells what is outside.
  let area = 0;
  for (let i = 0; i < flat.length; i += 2) {
    const j = (i + 2) % flat.length;
    area += (flat[i] as number) * (flat[j + 1] as number) - (flat[j] as number) * (flat[i + 1] as number);
  }
  const round = Math.sign(area);
  for (let i = 0; i < flat.length; i += 2) {
    const j = (i + 2) % flat.length;
    const [ax, ay, bx, by] = [flat[i], flat[i + 1], flat[j], flat[j + 1]] as [number, number, number, number];
    // The outward normal of an edge that is seen from the south looks down the picture.
    const down = (ax - bx) * round;
    if (down <= 0) continue;
    const light = Math.min(1, Math.max(0, 0.5 + ((ay - by) / Math.hypot(ax - bx, ay - by)) * 0.5 * Math.sign(ax - bx)));
    c.beginPath();
    c.moveTo(ax, ay);
    c.lineTo(bx, by);
    c.lineTo(bx, by - up);
    c.lineTo(ax, ay - up);
    c.closePath();
    c.fillStyle = `rgb(${Math.round(126 + light * 30)},${Math.round(110 + light * 26)},${Math.round(86 + light * 20)})`;
    c.fill();
    c.strokeStyle = "rgba(44,32,22,0.8)";
    c.lineWidth = Math.max(1, up / 7);
    c.stroke();
  }
}

/** A roof with a ridge along its longer side: one slope in the sun, the other in shade. */
function roof(
  c: CanvasRenderingContext2D,
  flat: readonly number[],
  paint: string | CanvasPattern,
  metre: number,
): void {
  let [best, ax, ay] = [0, 1, 0];
  for (let i = 0; i < flat.length; i += 2) {
    const j = (i + 2) % flat.length;
    const [dx, dy] = [(flat[j] as number) - (flat[i] as number), (flat[j + 1] as number) - (flat[i + 1] as number)];
    const long = Math.hypot(dx, dy);
    if (long > best) [best, ax, ay] = [long, dx / long, dy / long];
  }
  // Across the ridge, away from the sun.
  let [nx, ny] = [-ay, ax];
  if (nx * SUN_X + ny * SUN_Y < 0) [nx, ny] = [-nx, -ny];
  const across = { low: Infinity, high: -Infinity };
  const along = { low: Infinity, high: -Infinity };
  for (let i = 0; i < flat.length; i += 2) {
    const [px, py] = [flat[i] as number, flat[i + 1] as number];
    for (const [range, at] of [
      [across, px * nx + py * ny],
      [along, px * ax + py * ay],
    ] as const) {
      range.low = Math.min(range.low, at);
      range.high = Math.max(range.high, at);
    }
  }
  c.save();
  c.beginPath();
  for (let i = 0; i < flat.length; i += 2) c.lineTo(flat[i] as number, flat[i + 1] as number);
  c.closePath();
  c.fillStyle = paint;
  c.fill();
  const light = c.createLinearGradient(nx * across.low, ny * across.low, nx * across.high, ny * across.high);
  light.addColorStop(0, "rgba(255,214,168,0.2)");
  light.addColorStop(0.49, "rgba(255,222,178,0.34)");
  light.addColorStop(0.51, "rgba(8,10,14,0.1)");
  light.addColorStop(1, "rgba(8,10,14,0.34)");
  c.fillStyle = light;
  c.fill();
  c.strokeStyle = "rgba(24,16,12,0.85)";
  c.lineWidth = Math.max(1.5, metre * 0.24);
  c.stroke();
  // The ridge itself, bright.
  c.clip();
  const middle = (across.low + across.high) / 2;
  const at = (l: number): [number, number] => [nx * middle + ax * l, ny * middle + ay * l];
  c.beginPath();
  c.moveTo(...at(along.low));
  c.lineTo(...at(along.high));
  c.strokeStyle = "rgba(24,16,12,0.7)";
  c.lineWidth = Math.max(2.5, metre * 0.52);
  c.stroke();
  c.strokeStyle = "rgba(214,176,136,0.8)";
  c.lineWidth = Math.max(1, metre * 0.24);
  c.stroke();
  // Chimneys beside the ridge: a long roof without them is only a dark slab.
  const deep = across.high - across.low;
  for (let l = along.low + 4 * metre; l < along.high - 3 * metre; l += (9 + 7 * chance(best, l)) * metre) {
    const off = deep * (chance(l, best) < 0.5 ? -0.2 : 0.17);
    const [px, py] = [nx * (middle + off) + ax * l, ny * (middle + off) + ay * l];
    const s = metre * 0.62;
    c.fillStyle = "rgba(8,10,14,0.45)";
    c.fillRect(px - s + s * 1.1, py - s + s * 0.9, s * 2, s * 2);
    c.fillStyle = "#8d6a55";
    c.fillRect(px - s, py - s, s * 2, s * 2);
    c.fillStyle = "#2a211c";
    c.fillRect(px - s * 0.5, py - s * 0.6, s, s);
  }
  c.restore();
}
