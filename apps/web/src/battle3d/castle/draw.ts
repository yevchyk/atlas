import { type FortView, pieceOnField } from "@atlas/battle/field";
import { type FortPiece, type FortRules, isWall, type StructureKind } from "@atlas/shared";

/** The part of the field on the plan: the yard and a strip around it, centimetres. */
const RIM = 700;
export function windowOf(fort: FortView, rules: FortRules) {
  const half = (rules.cells * rules.step) / 2;
  return { x: fort.castle.x - half - RIM, y: fort.castle.y - half - RIM, size: 2 * (half + RIM) };
}

const colors = {
  fence: "#d8b988",
  gate: "#f0d28c",
  tower: "#e9d9b2",
  cannon: "#c9d4d6",
  moat: "#5fb0c8",
  trap: "#ff9d7a",
  broken: "#ff8f70",
  dark: "#141f22",
};

/** How far a tower shoots, centimetres; shown while towers are being placed. */
const reach = (kind: StructureKind, ranges: Partial<Record<StructureKind, number>>) => ranges[kind] ?? 0;

export function drawPlan(
  c: CanvasRenderingContext2D,
  p: {
    fort: FortView;
    pieces: readonly FortPiece[];
    rules: FortRules;
    land: CanvasImageSource;
    /** Side of the canvas, its own pixels. */
    pixels: number;
    /** Rings of fire around these. */
    ringed: StructureKind | null;
    ranges: Partial<Record<StructureKind, number>>;
    under: FortPiece | null;
  },
): void {
  const { fort, pieces, rules, pixels } = p;
  const window = windowOf(fort, rules);
  const k = pixels / window.size;
  const px = (x: number) => (x - window.x) * k;
  const py = (y: number) => (y - window.y) * k;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(p.land, 0, 0, pixels, pixels);
  // The yard: lines for walls, squares for towers. What lies outside of it is darker.
  const cell = rules.step * k;
  const [left, top, side] = [RIM * k, RIM * k, rules.cells * cell];
  c.fillStyle = "rgba(10,20,24,0.16)";
  c.fillRect(0, 0, pixels, pixels);
  c.fillStyle = "rgba(10,20,24,0.5)";
  c.beginPath();
  c.rect(0, 0, pixels, pixels);
  c.rect(left, top, side, side);
  c.fill("evenodd");
  c.strokeStyle = "rgba(241,234,217,0.2)";
  c.lineWidth = Math.max(1, pixels / 700);
  c.beginPath();
  for (let i = 0; i <= rules.cells; i++) {
    c.moveTo(left + i * cell, top);
    c.lineTo(left + i * cell, top + side);
    c.moveTo(left, top + i * cell);
    c.lineTo(left + side, top + i * cell);
  }
  c.stroke();
  arrow(c, fort, { left, top, side, cell });

  if (p.ringed) {
    const far = reach(p.ringed, p.ranges) * k;
    for (const piece of pieces.filter((x) => x.kind === p.ringed && !x.broken)) {
      const { a } = pieceOnField(piece, fort.castle, rules);
      c.beginPath();
      c.arc(px(a.x), py(a.y), far, 0, Math.PI * 2);
      c.fillStyle = "rgba(240,210,140,0.045)";
      c.fill();
      c.strokeStyle = "rgba(240,210,140,0.35)";
      c.stroke();
    }
  }

  const { castle } = fort;
  keep(c, px(castle.x), py(castle.y), (castle.size / 2) * k);

  const all = p.under ? [...pieces, p.under] : pieces;
  // Water lies under the walls, towers stand above them.
  const order: StructureKind[] = ["moat", "trap", "fence", "gate", "archer-tower", "cannon"];
  for (const kind of order) {
    for (const piece of all) {
      if (piece.kind !== kind) continue;
      c.globalAlpha = piece === p.under ? 0.55 : 1;
      const { a, b } = pieceOnField(piece, castle, rules);
      if (isWall(kind) && b) wall(c, piece, [px(a.x), py(a.y), px(b.x), py(b.y)], cell);
      else post(c, piece, px(a.x), py(a.y), cell);
    }
  }
  c.globalAlpha = 1;
}

/** The keep from above: a hipped roof between four round towers, all in the sun of the south-west. */
function keep(c: CanvasRenderingContext2D, x: number, y: number, half: number): void {
  const corners = [-1, 1].flatMap((dx) => [-1, 1].map((dy) => [x + dx * half * 0.86, y + dy * half * 0.86] as const));
  const tower = half * 0.38;
  c.fillStyle = "rgba(8,12,14,0.24)";
  for (const step of [0.25, 0.5, 0.75]) {
    const [sx, sy] = [half * step, -half * step * 0.8];
    c.beginPath();
    c.rect(x - half + sx, y - half + sy, half * 2, half * 2);
    for (const [tx, ty] of corners) {
      c.moveTo(tx + sx + tower, ty + sy);
      c.arc(tx + sx, ty + sy, tower, 0, Math.PI * 2);
    }
    c.fill();
  }
  c.fillStyle = "#6f675a";
  c.fillRect(x - half, y - half, half * 2, half * 2);
  // Four slopes that meet over the hall.
  const r = half * 0.8;
  const slopes: ReadonlyArray<readonly [string, number, number, number, number]> = [
    ["#5f3a2c", -r, -r, r, -r],
    ["#74452f", r, -r, r, r],
    ["#a5684a", r, r, -r, r],
    ["#91583d", -r, r, -r, -r],
  ];
  for (const [color, ax, ay, bx, by] of slopes) {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + ax, y + ay);
    c.lineTo(x + bx, y + by);
    c.closePath();
    c.fillStyle = color;
    c.fill();
  }
  for (const [tx, ty] of corners) {
    const round = (size: number, color: string) => {
      c.beginPath();
      c.arc(tx, ty, tower * size, 0, Math.PI * 2);
      c.fillStyle = color;
      c.fill();
    };
    round(1, "#40382f");
    round(0.88, "#b9ab90");
    round(0.6, "#7c7363");
  }
}

/** Where the enemy comes from. */
function arrow(
  c: CanvasRenderingContext2D,
  fort: FortView,
  { left, top, side, cell }: { left: number; top: number; side: number; cell: number },
): void {
  const { attacker } = fort.map.zones;
  const [dx, dy] = [fort.castle.x - attacker.x, fort.castle.y - attacker.y];
  const flat = Math.abs(dx) > Math.abs(dy);
  const middle = side / 2;
  const [x, y] = flat
    ? [dx > 0 ? left + cell * 0.2 : left + side - cell * 0.2, top + middle]
    : [left + middle, dy > 0 ? top + cell * 0.2 : top + side - cell * 0.2];
  c.save();
  c.translate(x, y);
  c.rotate(flat ? (dx > 0 ? 0 : Math.PI) : dy > 0 ? Math.PI / 2 : -Math.PI / 2);
  c.strokeStyle = "#ff8f70";
  c.lineWidth = cell * 0.13;
  c.lineJoin = c.lineCap = "round";
  for (const step of [0, 0.42, 0.84]) {
    c.globalAlpha = 0.45 + step * 0.6;
    c.beginPath();
    c.moveTo(cell * step, -cell * 0.38);
    c.lineTo(cell * (step + 0.36), 0);
    c.lineTo(cell * step, cell * 0.38);
    c.stroke();
  }
  c.restore();
}

function wall(
  c: CanvasRenderingContext2D,
  piece: FortPiece,
  [x1, y1, x2, y2]: readonly [number, number, number, number],
  cell: number,
): void {
  const line = (width: number, color: string, from = 0, to = 1, dx = 0, dy = 0) => {
    c.beginPath();
    c.moveTo(x1 + (x2 - x1) * from + dx, y1 + (y2 - y1) * from + dy);
    c.lineTo(x1 + (x2 - x1) * to + dx, y1 + (y2 - y1) * to + dy);
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  };
  c.lineCap = "round";
  c.setLineDash(piece.broken ? [cell * 0.16, cell * 0.22] : []);
  if (piece.kind === "moat") line(cell * 0.42, piece.broken ? colors.broken : colors.moat);
  else {
    line(cell * 0.24, "rgba(8,12,14,0.5)", 0, 1, cell * 0.15, -cell * 0.12);
    line(cell * 0.26, colors.dark);
    line(cell * 0.15, piece.broken ? colors.broken : colors.fence);
  }
  c.setLineDash([]);
  if (piece.kind === "fence" && !piece.broken) {
    // Stakes, one by one.
    c.lineCap = "butt";
    c.setLineDash([cell * 0.03, cell * 0.095]);
    line(cell * 0.15, "rgba(52,34,18,0.62)");
    c.setLineDash([]);
  }
  if (piece.kind === "gate") {
    c.lineCap = "butt";
    line(cell * 0.44, colors.dark, 0.16, 0.84);
    line(cell * 0.32, piece.broken ? colors.broken : colors.gate, 0.22, 0.48);
    line(cell * 0.32, piece.broken ? colors.broken : colors.gate, 0.52, 0.78);
  }
}

function post(c: CanvasRenderingContext2D, piece: FortPiece, x: number, y: number, cell: number): void {
  const color = (own: string) => (piece.broken ? colors.broken : own);
  const disc = (r: number, fill: string) => {
    c.beginPath();
    c.arc(x, y, r * cell, 0, Math.PI * 2);
    c.fillStyle = fill;
    c.fill();
  };
  c.lineCap = "round";
  if (piece.kind === "trap") {
    c.strokeStyle = color(colors.trap);
    c.lineWidth = cell * 0.09;
    for (const dx of [-0.2, 0, 0.2]) {
      c.beginPath();
      c.moveTo(x + (dx - 0.09) * cell, y + 0.18 * cell);
      c.lineTo(x + dx * cell, y - 0.2 * cell);
      c.lineTo(x + (dx + 0.09) * cell, y + 0.18 * cell);
      c.stroke();
    }
    return;
  }
  c.beginPath();
  c.arc(x + 0.2 * cell, y - 0.17 * cell, 0.4 * cell, 0, Math.PI * 2);
  c.fillStyle = "rgba(8,12,14,0.45)";
  c.fill();
  disc(0.42, colors.dark);
  disc(0.34, color(piece.kind === "cannon" ? colors.cannon : colors.tower));
  c.strokeStyle = colors.dark;
  c.lineWidth = cell * 0.07;
  if (piece.kind === "cannon") {
    disc(0.13, colors.dark);
    return;
  }
  // A bow with an arrow on it.
  c.beginPath();
  c.arc(x - 0.07 * cell, y, 0.17 * cell, -Math.PI / 2, Math.PI / 2);
  c.moveTo(x - 0.17 * cell, y);
  c.lineTo(x + 0.2 * cell, y);
  c.stroke();
}
