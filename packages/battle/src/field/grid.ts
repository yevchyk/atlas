import type { FieldMap } from "@atlas/shared";
import { clamp, div, type Point } from "./math";

/** Side of one square of the walking map, centimetres. */
export const cellSize = 200;

export const ground = { open: 0, street: 1, park: 2, water: 3, building: 4, bridge: 5 } as const;

/** What stands on the field for a while: walls, gates, thorns. Zero = nothing. */
export const barrier = {
  none: 0,
  attackerWall: 1,
  defenderWall: 2,
  attackerGate: 3,
  defenderGate: 4,
  thorns: 5,
} as const;

/** So far from its line a wall bars the way, centimetres. */
export const wallReach = 150;

/** The field cut into squares: where one can walk, what hides a shot. Made once per map, never changes. */
export interface FieldGrid {
  map: FieldMap;
  /** Squares along a side. */
  n: number;
  ground: Uint8Array;
  /** Steps to the nearest obstacle, up to 4. */
  room: Uint8Array;
  /** The same for those who swim: water is no obstacle, and the far bank can be reached. */
  swim: Uint8Array;
}

const inside = (outline: readonly number[], x: number, y: number): boolean => {
  let odd = false;
  for (let i = 0, j = outline.length - 2; i < outline.length; j = i, i += 2) {
    const [xi, yi] = [outline[i] as number, outline[i + 1] as number];
    const [xj, yj] = [outline[j] as number, outline[j + 1] as number];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
  }
  return odd;
};

function fillOutline(g: FieldGrid, outline: readonly number[], value: number): void {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < outline.length; i += 2) {
    x0 = Math.min(x0, outline[i] as number);
    x1 = Math.max(x1, outline[i] as number);
    y0 = Math.min(y0, outline[i + 1] as number);
    y1 = Math.max(y1, outline[i + 1] as number);
  }
  const last = g.n - 1;
  for (let cy = clamp(div(y0, cellSize), 0, last); cy <= clamp(div(y1, cellSize), 0, last); cy++) {
    for (let cx = clamp(div(x0, cellSize), 0, last); cx <= clamp(div(x1, cellSize), 0, last); cx++) {
      if (inside(outline, cx * cellSize + cellSize / 2, cy * cellSize + cellSize / 2)) g.ground[cy * g.n + cx] = value;
    }
  }
}

/** Visits every square whose middle is within `reach` of a line. */
export function alongLine(n: number, line: readonly number[], reach: number, visit: (cell: number) => void): void {
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, ay, bx, by] = line.slice(i, i + 4) as [number, number, number, number];
    const last = n - 1;
    const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
    for (
      let cy = clamp(div(Math.min(ay, by) - reach, cellSize), 0, last);
      cy <= clamp(div(Math.max(ay, by) + reach, cellSize), 0, last);
      cy++
    ) {
      for (
        let cx = clamp(div(Math.min(ax, bx) - reach, cellSize), 0, last);
        cx <= clamp(div(Math.max(ax, bx) + reach, cellSize), 0, last);
        cx++
      ) {
        const px = cx * cellSize + cellSize / 2;
        const py = cy * cellSize + cellSize / 2;
        const t = len2 === 0 ? 0 : clamp(((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len2, 0, 1);
        const dx = px - (ax + (bx - ax) * t);
        const dy = py - (ay + (by - ay) * t);
        if (dx * dx + dy * dy <= reach * reach) visit(cy * n + cx);
      }
    }
  }
}

export function prepareField(map: FieldMap): FieldGrid {
  const n = Math.ceil(map.size / cellSize);
  const g: FieldGrid = {
    map,
    n,
    ground: new Uint8Array(n * n),
    room: new Uint8Array(n * n),
    swim: new Uint8Array(n * n),
  };
  for (const p of map.parks) fillOutline(g, p, ground.park);
  for (const p of map.squares) fillOutline(g, p, ground.street);
  for (const s of map.streets) {
    if (s.kind === "path") continue;
    alongLine(n, s.line, Math.max(div(s.width, 2), 100), (c) => {
      g.ground[c] = ground.street;
    });
  }
  for (const w of map.water) fillOutline(g, w, ground.water);
  for (const h of map.buildings) fillOutline(g, h.outline, ground.building);
  for (const b of map.bridges) {
    alongLine(n, b.line, div(b.width, 2), (c) => {
      g.ground[c] = ground.bridge;
    });
  }
  g.room = roomFor(g, false);
  // Most fields have no water: then it is the same for everybody.
  g.swim = map.water.length > 0 ? roomFor(g, true) : g.room;
  return g;
}

/** Steps from every square to the nearest obstacle, for those who walk or for those who swim as well. */
function roomFor(g: FieldGrid, swims: boolean): Uint8Array {
  const { n } = g;
  const bars = (c: number) => g.ground[c] === ground.building || (!swims && g.ground[c] === ground.water);
  const room = new Uint8Array(n * n).fill(4);
  const pocket = pockets(g, bars);
  // Rings outwards from every obstacle.
  let edge: number[] = [];
  for (let c = 0; c < n * n; c++) {
    if (bars(c) || pocket[c] === 1) {
      room[c] = 0;
      edge.push(c);
    }
  }
  for (let step = 1; step < 4; step++) {
    const next: number[] = [];
    for (const c of edge) {
      const x = c % n;
      for (const [dx, dy] of around) {
        const nx = x + dx;
        const at = c + dx + dy * n;
        if (nx < 0 || nx >= n || at < 0 || at >= n * n) continue;
        if ((room[at] as number) > step) {
          room[at] = step;
          next.push(at);
        }
      }
    }
    edge = next;
  }
  return room;
}

/** An army needs this share of its zone to be open ground, percent. */
export const LEAST_OPEN = 35;

/**
 * The piece of ground where the attackers line up: the largest one, or the far bank of a river when nearly all of
 * their zone lies there.
 */
function bankOf(g: FieldGrid, piece: Int32Array, largest: number): number {
  const { x, y, w, h } = g.map.zones.attacker;
  const cells = new Map<number, number>();
  let all = 0;
  for (let py = y - h; py < y + h; py += cellSize) {
    for (let px = x - w; px < x + w; px += cellSize) {
      all++;
      if (px < 0 || py < 0 || px >= g.map.size || py >= g.map.size) continue;
      const at = piece[cellAt(g, { x: px, y: py })] as number;
      if (at > 0) cells.set(at, (cells.get(at) ?? 0) + 1);
    }
  }
  const enough = (p: number) => (cells.get(p) ?? 0) * 100 >= all * LEAST_OPEN;
  if (all === 0 || enough(largest)) return largest;
  const [most] = [...cells].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  return most && enough(most[0]) ? most[0] : largest;
}

/**
 * Closed yards and other places nobody can walk out of: everything except the largest open piece, and the far bank
 * when an army stands there.
 */
function pockets(g: FieldGrid, bars: (cell: number) => boolean): Uint8Array {
  const { n } = g;
  const open = (c: number) => !bars(c);
  const piece = new Int32Array(n * n);
  let count = 0;
  let largest = 0;
  let most = 0;
  for (let start = 0; start < n * n; start++) {
    if (piece[start] !== 0 || !open(start)) continue;
    count++;
    const size = spread(
      n,
      [start],
      (c) => piece[c] === 0 && open(c),
      (c) => {
        piece[c] = count;
      },
    );
    if (size > most) {
      most = size;
      largest = count;
    }
  }
  const bank = bankOf(g, piece, largest);
  return Uint8Array.from(piece, (p) => (p === largest || p === bank ? 0 : 1));
}

/** Goes from square to square, never across a corner, wherever `free` lets it; answers how many it has been to. */
export function spread(
  n: number,
  from: readonly number[],
  free: (cell: number) => boolean,
  visit: (cell: number) => void,
): number {
  const queue = [...from];
  for (const c of from) visit(c);
  let size = 0;
  while (queue.length > 0) {
    const c = queue.pop() as number;
    size++;
    const x = c % n;
    for (const [at, inside] of [
      [c - 1, x > 0],
      [c + 1, x < n - 1],
      [c - n, c >= n],
      [c + n, c < n * (n - 1)],
    ] as const) {
      if (!inside || !free(at)) continue;
      visit(at);
      queue.push(at);
    }
  }
  return size;
}

export const around: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];

export const cellAt = (g: FieldGrid, p: Point): number => {
  const x = clamp(div(p.x, cellSize), 0, g.n - 1);
  const y = clamp(div(p.y, cellSize), 0, g.n - 1);
  return y * g.n + x;
};
export const cellMiddle = (g: FieldGrid, cell: number): Point => ({
  x: (cell % g.n) * cellSize + cellSize / 2,
  y: div(cell, g.n) * cellSize + cellSize / 2,
});

/** Nobody can stand there; with `swims`, not even those who swim. */
export const solid = (g: FieldGrid, cell: number, swims = false): boolean =>
  ((swims ? g.swim : g.room)[cell] as number) === 0;

/** Walks the squares a line crosses; stops and answers false when `free` refuses one. */
export function lineIsFree(g: FieldGrid, a: Point, b: Point, free: (cell: number) => boolean): boolean {
  const steps = Math.max(1, div(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)), cellSize / 2));
  let last = -1;
  for (let i = 0; i <= steps; i++) {
    const cell = cellAt(g, { x: a.x + div((b.x - a.x) * i, steps), y: a.y + div((b.y - a.y) * i, steps) });
    if (cell === last) continue;
    last = cell;
    if (!free(cell)) return false;
  }
  return true;
}

/** Houses hide; water, parks and walls do not. */
export const sees = (g: FieldGrid, a: Point, b: Point): boolean =>
  lineIsFree(g, a, b, (c) => g.ground[c] !== ground.building);

/** The closest square to `p` that `free` accepts, searched in growing rings. */
export function nearestFree(g: FieldGrid, p: Point, free: (cell: number) => boolean, rings = 40): Point | null {
  const start = cellAt(g, p);
  if (free(start)) return p;
  const [sx, sy] = [start % g.n, div(start, g.n)];
  for (let r = 1; r <= rings; r++) {
    let best: number | null = null;
    let least = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const [x, y] = [sx + dx, sy + dy];
        if (x < 0 || y < 0 || x >= g.n || y >= g.n) continue;
        const c = y * g.n + x;
        const d = dx * dx + dy * dy;
        if (d < least && free(c)) {
          least = d;
          best = c;
        }
      }
    }
    if (best !== null) return cellMiddle(g, best);
  }
  return null;
}

/** Price of walking through a square; Infinity = no way. */
export type StepCost = (cell: number) => number;

/**
 * The cheapest way over the squares (A*), as a list of corner points. Equal ways are settled by the
 * square's number, so every machine finds the same one. `near` accepts stopping short of a blocked goal.
 */
export function findWay(g: FieldGrid, from: Point, to: Point, stepCost: StepCost, near = 0): Point[] | null {
  const n = g.n;
  // Every square is asked about many times, from all its neighbours: its price is worked out once.
  const known = new Float64Array(n * n);
  const cost = (c: number): number => {
    if (known[c] === 0) known[c] = stepCost(c);
    return known[c] as number;
  };
  const start = cellAt(g, from);
  const goal = cellAt(g, to);
  const [gx, gy] = [goal % n, div(goal, n)];
  const price = new Float64Array(n * n).fill(Infinity);
  const parent = new Int32Array(n * n).fill(-1);
  const done = new Uint8Array(n * n);
  const guess = (c: number) => {
    const dx = Math.abs((c % n) - gx);
    const dy = Math.abs(div(c, n) - gy);
    return 800 * Math.max(dx, dy) + 331 * Math.min(dx, dy);
  };
  // A binary heap of [total, cell], ordered by both.
  const heapKey: number[] = [];
  const heapCell: number[] = [];
  const before = (i: number, j: number) => {
    const d = (heapKey[i] as number) - (heapKey[j] as number);
    return d < 0 || (d === 0 && (heapCell[i] as number) < (heapCell[j] as number));
  };
  const swap = (i: number, j: number) => {
    const key = heapKey[i] as number;
    const cell = heapCell[i] as number;
    heapKey[i] = heapKey[j] as number;
    heapCell[i] = heapCell[j] as number;
    heapKey[j] = key;
    heapCell[j] = cell;
  };
  const push = (key: number, cell: number) => {
    heapKey.push(key);
    heapCell.push(cell);
    let i = heapKey.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!before(i, up)) break;
      swap(i, up);
      i = up;
    }
  };
  const pop = (): number => {
    const top = heapCell[0] as number;
    const key = heapKey.pop() as number;
    const cell = heapCell.pop() as number;
    if (heapKey.length > 0) {
      heapKey[0] = key;
      heapCell[0] = cell;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        let least = i;
        if (l < heapKey.length && before(l, least)) least = l;
        if (l + 1 < heapKey.length && before(l + 1, least)) least = l + 1;
        if (least === i) break;
        swap(i, least);
        i = least;
      }
    }
    return top;
  };
  price[start] = 0;
  push(guess(start), start);
  let best = start;
  let bestGuess = guess(start);
  while (heapKey.length > 0) {
    const c = pop();
    if (done[c]) continue;
    done[c] = 1;
    const left = guess(c);
    if (left < bestGuess) {
      bestGuess = left;
      best = c;
    }
    if (c === goal || (near > 0 && left <= near * 4)) {
      best = c;
      break;
    }
    const x = c % n;
    for (let k = 0; k < 8; k++) {
      const [dx, dy] = around[k] as readonly [number, number];
      const nx = x + dx;
      const at = c + dx + dy * n;
      if (nx < 0 || nx >= n || at < 0 || at >= n * n || done[at]) continue;
      const step = cost(at);
      if (step === Infinity) continue;
      // No squeezing diagonally between two corners.
      if (k > 3 && (cost(c + dx) === Infinity || cost(c + dy * n) === Infinity)) continue;
      const total = (price[c] as number) + step * (k > 3 ? 14 : 10);
      if (total < (price[at] as number)) {
        price[at] = total;
        parent[at] = c;
        push(total + guess(at), at);
      }
    }
  }
  if (best === start && start !== goal) return null;
  const cells: number[] = [];
  for (let c = best; c !== -1; c = parent[c] as number) cells.push(c);
  cells.reverse();
  // Straighten the staircase: keep only the corners one cannot see past.
  const points = cells.map((c) => cellMiddle(g, c));
  const dear = (c: number) => cost(c) > 160;
  const way: Point[] = [];
  let i = 0;
  while (i < points.length - 1) {
    let j = Math.min(points.length - 1, i + 24);
    while (j > i + 1) {
      const rough = dear(cells[i] as number) || dear(cells[j] as number);
      if (!rough && lineIsFree(g, points[i] as Point, points[j] as Point, (c) => !dear(c))) break;
      j--;
    }
    way.push(points[j] as Point);
    i = j;
  }
  if (best === goal && way.length > 0) way[way.length - 1] = { x: to.x, y: to.y };
  return way.length > 0 ? way : [{ x: to.x, y: to.y }];
}
