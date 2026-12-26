import type { FortView } from "@atlas/battle/field";
import { type FortPiece, type FortRules, fortLimits, isWall } from "@atlas/shared";
import type { SpriteName, Sprites } from "./pictures";
import { type GridPoint, jointsOf, keyOf } from "./plan";

/** Land that stays in sight beyond the yard on every side, centimetres. */
const RIM = 650;
/** Squares around the ready wall where something may stand too: traps, a ditch. */
const OUTSIDE = 2;
/** A piece falls into its place, then its dust settles, milliseconds. */
const FALL_MS = 150;
const DUST_MS = 280;
export const SETTLE_MS = FALL_MS + DUST_MS;

export type Side = "north" | "south" | "west" | "east";

/** The side of the yard a way leads in from: `half` the yard is so many squares wide. */
export function sideOf(way: readonly GridPoint[], half: number, rules: FortRules): Side {
  const middle = rules.cells / 2;
  const far = (p: GridPoint) => Math.max(Math.abs(p.x - middle), Math.abs(p.y - middle));
  const at = stepsOf(way).find((p) => far(p) <= half) ?? way[0] ?? { x: middle, y: 0 };
  const [dx, dy] = [at.x - middle, at.y - middle];
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? "west" : "east";
  return dy < 0 ? "north" : "south";
}

/** Points along a way, a tenth of a square apart; its corners are walked round. */
function stepsOf(way: readonly GridPoint[]): GridPoint[] {
  let line = [...way];
  for (let round = 0; round < 3; round++) {
    line = line.flatMap((p, i): GridPoint[] => {
      const next = line[i + 1];
      if (!next) return [p];
      const cut = (t: number) => ({ x: p.x + (next.x - p.x) * t, y: p.y + (next.y - p.y) * t });
      return i === 0 ? [p, cut(0.75)] : [cut(0.25), cut(0.75)];
    });
  }
  return line.flatMap((p, i) => {
    const next = line[i + 1];
    if (!next) return [p];
    const n = Math.max(1, Math.ceil(Math.hypot(next.x - p.x, next.y - p.y) * 10));
    return Array.from({ length: n }, (_, k) => ({
      x: p.x + ((next.x - p.x) * k) / n,
      y: p.y + ((next.y - p.y) * k) / n,
    }));
  });
}

/** What of the field the board shows. */
export interface View {
  /** Its north-western corner on the field, centimetres. */
  x: number;
  y: number;
  /** Pixels of the board in a centimetre. */
  k: number;
  width: number;
  height: number;
}

/** Half of the part of the yard a castle of this size can fill, squares: a small fort is drawn large. */
export function halfOf({ pieces, townHall }: Pick<FortView, "pieces" | "townHall">, rules: FortRules): number {
  const middle = rules.cells / 2;
  const far = pieces.flatMap((p) => {
    const inside = isWall(p.kind) ? 0 : 0.5;
    return [Math.abs(p.x + inside - middle), Math.abs(p.y + inside - middle)];
  });
  const ring = fortLimits(rules, townHall).ring + OUTSIDE;
  return Math.min(middle, Math.max(ring, Math.ceil(Math.max(0, ...far)) + 1));
}

/**
 * The yard as large as it fits on a board `width` by `height` pixels, the upper `top` of which lies under other
 * things. Land that is left over is shown where the enemy comes from.
 */
export function viewOf(
  fort: FortView,
  rules: FortRules,
  { width, height, top }: { width: number; height: number; top: number },
  side: Side,
): View {
  const half = halfOf(fort, rules) * rules.step;
  const k = Math.min(width, height - top) / (2 * (half + RIM));
  const free = (height - top) / k - 2 * (half + RIM);
  const over = side === "north" ? free : side === "south" ? 0 : free / 2;
  return {
    x: fort.castle.x - width / k / 2,
    y: fort.castle.y - half - RIM - over - top / k,
    k,
    width,
    height,
  };
}

/** A picture on the plan; places and sizes in squares of its grid. */
interface Stamp {
  sprite: SpriteName;
  x: number;
  y: number;
  w: number;
  h: number;
  /** What stands further to the south covers what is behind it. */
  foot: number;
  /** A part of the picture: left, top, width and height as shares of it. */
  part?: readonly [number, number, number, number];
  /** Quarter turns to the right. */
  turn?: number;
  since?: number | undefined;
}

const turns: Record<Side, number> = { north: 0, east: 1, south: 2, west: 3 };

/** How each piece that stands looks from above. Water and traps lie on the ground and are drawn before. */
function stampsOf(piece: FortPiece, enemy: Side): Stamp[] {
  const { kind, x, y, dir, broken } = piece;
  if (isWall(kind) && broken) {
    if (dir === "h") return [{ sprite: "fence-broken", x: x - 0.06, y: y - 0.36, w: 1.12, h: 0.51, foot: y }];
    const end = { sprite: "fence-v", x: x - 0.165, w: 0.33, h: 0.3 } as const;
    return [
      { ...end, y, part: [0, 0, 1, 0.3], foot: y + 0.3 },
      { sprite: "fence-broken", x: x - 0.24, y: y + 0.36, w: 0.48, h: 0.3, part: [0.36, 0.5, 0.3, 0.5], foot: y + 0.6 },
      { ...end, y: y + 0.7, part: [0, 0.7, 1, 0.3], foot: y + 0.99 },
    ];
  }
  switch (kind) {
    case "fence":
      return dir === "h"
        ? [{ sprite: "fence", x, y: y - 0.38, w: 1, h: 0.55, foot: y }]
        : [{ sprite: "fence-v", x: x - 0.165, y, w: 0.33, h: 1, foot: y + 0.99 }];
    case "gate":
      return dir === "h"
        ? [{ sprite: "gate", x: x - 0.13, y: y - 0.5, w: 1.26, h: 0.72, foot: y + 0.04 }]
        : [{ sprite: "gate-v", x: x - 0.19, y: y - 0.22, w: 0.38, h: 1.36, foot: y + 1.02 }];
    case "archer-tower":
      return broken
        ? [{ sprite: "ruin", x: x - 0.06, y: y + 0.05, w: 1.12, h: 0.93, foot: y + 0.95 }]
        : [{ sprite: "archer-tower", x: x - 0.03, y: y - 0.58, w: 1.06, h: 1.55, foot: y + 0.95 }];
    case "cannon":
      return broken
        ? [{ sprite: "ruin", x: x + 0.05, y: y + 0.1, w: 0.9, h: 0.75, foot: y + 0.9 }]
        : [{ sprite: "cannon", x: x + 0.04, y: y - 0.06, w: 0.92, h: 1.08, foot: y + 0.94, turn: turns[enemy] }];
    default:
      return [];
  }
}

/** A post stands where a wall ends or turns, and not before the wall does. */
const posts = (pieces: readonly FortPiece[], fresh: ReadonlyMap<string, number>): Stamp[] =>
  jointsOf(pieces)
    .filter(({ ways, gate }) => {
      const straight = ways.size === 2 && ways.has("n") === ways.has("s");
      return !straight && !(gate && ways.size === 1);
    })
    .map(({ x, y, of }) => {
      const times = of.map((piece) => fresh.get(keyOf(piece)));
      const since = times.includes(undefined) ? undefined : Math.min(...(times as number[]));
      return { sprite: "post", x: x - 0.2, y: y - 0.42, w: 0.4, h: 0.56, foot: y + 0.03, since };
    });

/** Everything is drawn here first, so that it throws one shadow on the ground. */
let layer: HTMLCanvasElement | null = null;

export function drawPlan(
  c: CanvasRenderingContext2D,
  p: {
    view: View;
    land: CanvasImageSource;
    sprites: Sprites;
    fort: FortView;
    rules: FortRules;
    pieces: readonly FortPiece[];
    /** Where the enemy walks around the wall. */
    gaps: readonly GridPoint[];
    /** How the enemy comes to the keep. */
    way: readonly GridPoint[];
    /** The upper edge of the board lies under other things so far down, pixels. */
    covered: number;
    /** The finger is down: the grid shows where things can stand. */
    drawing: boolean;
    /** When a piece was put down, by its key: the new ones fall into their places. */
    fresh: ReadonlyMap<string, number>;
    now: number;
  },
): void {
  const { view, sprites, fort, rules, pieces, fresh, now } = p;
  const { k, width, height } = view;
  const cell = rules.step * k;
  const middle = rules.cells / 2;
  const left = (fort.castle.x - view.x) * k - middle * cell;
  const top = (fort.castle.y - view.y) * k - middle * cell;
  const half = halfOf(fort, rules);
  const enemy = sideOf(p.way, half, rules);

  const stamp = (on: CanvasRenderingContext2D, s: Stamp) => {
    const image = sprites[s.sprite];
    let [x, y] = [left + s.x * cell, top + s.y * cell];
    const [w, h] = [s.w * cell, s.h * cell];
    const age = s.since === undefined ? FALL_MS : now - s.since;
    if (age < 0) return;
    const up = 1 - Math.min(1, age / FALL_MS);
    y -= up * up * cell * 0.7;
    on.globalAlpha = 1 - up * 0.6;
    if (!image) {
      on.fillStyle = "#b98a55";
      on.fillRect(x, y, w, h);
    } else if (s.part) {
      const [px, py, pw, ph] = s.part;
      const [iw, ih] = [image.naturalWidth, image.naturalHeight];
      on.drawImage(image, px * iw, py * ih, pw * iw, ph * ih, x, y, w, h);
    } else if (s.turn) {
      on.save();
      on.translate(x + w / 2, y + h / 2);
      on.rotate((s.turn * Math.PI) / 2);
      [x, y] = [-w / 2, -h / 2];
      on.drawImage(image, x, y, w, h);
      on.restore();
    } else on.drawImage(image, x, y, w, h);
    on.globalAlpha = 1;
  };

  c.setTransform(1, 0, 0, 1, 0, 0);
  c.imageSmoothingQuality = "high";
  c.drawImage(p.land, 0, 0, width, height);
  trail(c, sprites.arrow, p.way, {
    left,
    top,
    cell,
    keep: { x: middle, y: middle, r: (fort.castle.size / rules.step) * 0.62 },
    box: { left: 0, top: p.covered, right: width, bottom: height },
  });
  if (p.drawing) grid(c, { left, top, cell, cells: rules.cells });
  ditches(c, sprites, pieces, { left, top, cell });
  for (const t of pieces) {
    if (t.kind !== "trap") continue;
    if (t.broken) c.filter = "grayscale(1) brightness(0.5)";
    stamp(c, {
      sprite: "trap",
      x: t.x + 0.06,
      y: t.y - 0.01,
      w: 0.88,
      h: 0.98,
      foot: t.y,
      since: fresh.get(keyOf(t)),
    });
    c.filter = "none";
  }

  layer ??= document.createElement("canvas");
  if (layer.width !== width || layer.height !== height) [layer.width, layer.height] = [width, height];
  const above = layer.getContext("2d");
  if (!above) return;
  above.clearRect(0, 0, width, height);
  above.imageSmoothingQuality = "high";
  const size = (fort.castle.size / rules.step) * 1.34;
  const { naturalWidth: wide = 1, naturalHeight: tall = 1 } = sprites.keep ?? {};
  const keep: Stamp = {
    sprite: "keep",
    x: middle - size / 2,
    y: middle + size * (0.505 - tall / wide),
    w: size,
    h: (size * tall) / wide,
    foot: middle + size * 0.45,
  };
  const all = [
    keep,
    ...posts(pieces, fresh),
    ...pieces.flatMap((piece) => stampsOf(piece, enemy).map((s): Stamp => ({ ...s, since: fresh.get(keyOf(piece)) }))),
  ].sort((a, b) => a.foot - b.foot || a.x - b.x);
  for (const s of all) stamp(above, s);
  c.save();
  c.shadowColor = "rgba(10,12,8,0.6)";
  c.shadowBlur = cell * 0.14;
  c.shadowOffsetX = cell * 0.09;
  c.shadowOffsetY = cell * 0.1;
  c.drawImage(layer, 0, 0);
  c.restore();
  for (const s of all) dust(c, s, { left, top, cell, now });
  // While the pieces are still falling it is too early to look for gaps.
  if (fresh.size === 0)
    for (const gap of p.gaps) warning(c, left + gap.x * cell, top + gap.y * cell, Math.max(cell * 0.3, width / 60));
}

/** The paint of the trail is the paint of the arrow. */
const PAINT = "#a3332a";

/** Painted on the grass: an arrow where they come from, and the way they take from there to the keep. */
function trail(
  c: CanvasRenderingContext2D,
  image: Sprites["arrow"],
  way: readonly GridPoint[],
  at: {
    left: number;
    top: number;
    cell: number;
    keep: GridPoint & { r: number };
    /** The part of the board that is in sight. */
    box: { left: number; top: number; right: number; bottom: number };
  },
): void {
  const { cell, keep, box } = at;
  const points = stepsOf(way).map((p) => ({ x: at.left + p.x * cell, y: at.top + p.y * cell }));
  const long = cell * 1.5;
  const wide = image ? (long * image.naturalWidth) / image.naturalHeight : long;
  /** The arrow lies along the way and wholly in sight, as far out as there is room for it. */
  const back = Math.round(long / (cell / 10));
  const rim = cell * 0.12;
  const seen = ({ x, y }: GridPoint) =>
    x > box.left + rim && x < box.right - rim && y > box.top + rim && y < box.bottom - rim;
  let tip = points.findIndex((p, i) => {
    const tail = points[i - back];
    if (!tail) return false;
    const [dx, dy] = [p.x - tail.x, p.y - tail.y];
    const d = Math.hypot(dx, dy) || 1;
    const [nx, ny] = [(-dy / d) * (wide / 2), (dx / d) * (wide / 2)];
    return [p, tail, { x: p.x - nx, y: p.y - ny }, { x: p.x + nx, y: p.y + ny }].every(seen);
  });
  if (tip < 0) tip = Math.min(points.length - 1, back);
  const [head, tail] = [points[tip], points[Math.max(0, tip - back)]];
  if (!head || !tail) return;

  c.save();
  c.globalAlpha = 0.82;
  const foot = { x: at.left + keep.x * cell, y: at.top + keep.y * cell };
  const rest = points.slice(tip + 2).filter((p) => Math.hypot(p.x - foot.x, p.y - foot.y) > keep.r * cell);
  c.beginPath();
  for (const p of rest) c.lineTo(p.x, p.y);
  c.strokeStyle = PAINT;
  c.lineWidth = cell * 0.13;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.setLineDash([cell * 0.16, cell * 0.25]);
  c.stroke();
  if (image) {
    c.translate((head.x + tail.x) / 2, (head.y + tail.y) / 2);
    c.rotate(Math.atan2(head.y - tail.y, head.x - tail.x) - Math.PI / 2);
    c.drawImage(image, -wide / 2, -long / 2, wide, long);
  }
  c.restore();
}

function grid(c: CanvasRenderingContext2D, g: { left: number; top: number; cell: number; cells: number }): void {
  const side = g.cells * g.cell;
  c.beginPath();
  for (let i = 0; i <= g.cells; i++) {
    c.moveTo(g.left + i * g.cell, g.top);
    c.lineTo(g.left + i * g.cell, g.top + side);
    c.moveTo(g.left, g.top + i * g.cell);
    c.lineTo(g.left + side, g.top + i * g.cell);
  }
  c.strokeStyle = "rgba(255,243,220,0.3)";
  c.lineWidth = Math.max(1, g.cell / 40);
  c.stroke();
}

/** Ditches run into one another: first the banks of all of them, then the water. */
function ditches(
  c: CanvasRenderingContext2D,
  sprites: Sprites,
  pieces: readonly FortPiece[],
  { left, top, cell }: { left: number; top: number; cell: number },
): void {
  const spans = pieces.filter((p) => p.kind === "moat" && !p.broken);
  if (spans.length === 0) return;
  const [bank, water] = [cell * 0.31, cell * 0.17];
  const ends = new Map<string, { x: number; y: number; ways: Set<string> }>();
  for (const { x, y, dir } of spans) {
    for (const [ex, ey] of [
      [x, y],
      [x + (dir === "h" ? 1 : 0), y + (dir === "v" ? 1 : 0)],
    ] as const) {
      const end = ends.get(`${ex}:${ey}`) ?? { x: left + ex * cell, y: top + ey * cell, ways: new Set<string>() };
      end.ways.add(dir ?? "");
      ends.set(`${ex}:${ey}`, end);
    }
  }
  const discs = (r: number, color: string, turned: boolean) => {
    c.fillStyle = color;
    for (const { x, y, ways } of ends.values()) {
      if (turned && ways.size < 2) continue;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
  };
  discs(bank, "#5e4a36", false);
  discs(water, "#35505f", false);
  for (const { x, y, dir } of spans) {
    const image = sprites[dir === "h" ? "moat" : "moat-v"];
    if (!image) continue;
    const [px, py] = [left + x * cell, top + y * cell];
    if (dir === "h") c.drawImage(image, px, py - bank, cell, bank * 2);
    else c.drawImage(image, px - bank, py, bank * 2, cell);
  }
  discs(water, "#35505f", true);
}

/** The dust a new piece raises where it has fallen. */
function dust(
  c: CanvasRenderingContext2D,
  s: Stamp,
  { left, top, cell, now }: { left: number; top: number; cell: number; now: number },
): void {
  const t = s.since === undefined ? 1 : (now - s.since - FALL_MS * 0.8) / DUST_MS;
  if (t <= 0 || t >= 1) return;
  const [x, y] = [left + (s.x + s.w / 2) * cell, top + (s.y + s.h) * cell];
  c.fillStyle = `rgba(214,193,150,${0.55 * (1 - t)})`;
  for (const at of [-0.5, -0.25, 0, 0.25, 0.5]) {
    c.beginPath();
    c.arc(
      x + at * cell * s.w * (0.9 + t * 0.6),
      y - cell * (0.05 + t * 0.16 * (1 - Math.abs(at))),
      cell * (0.07 + t * 0.13),
      0,
      Math.PI * 2,
    );
    c.fill();
  }
}

/** Here the wall is open. */
function warning(c: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  c.save();
  c.translate(x, y);
  c.beginPath();
  c.moveTo(0, -r);
  c.lineTo(r * 1.02, r * 0.78);
  c.lineTo(-r * 1.02, r * 0.78);
  c.closePath();
  c.lineJoin = "round";
  c.lineWidth = r * 0.62;
  c.strokeStyle = "#211d19";
  c.stroke();
  c.lineWidth = r * 0.24;
  c.strokeStyle = "#ff9980";
  c.fillStyle = "#ff9980";
  c.stroke();
  c.fill();
  c.fillStyle = "#211d19";
  c.fillRect(-r * 0.11, -r * 0.4, r * 0.22, r * 0.62);
  c.fillRect(-r * 0.11, r * 0.36, r * 0.22, r * 0.22);
  c.restore();
}
