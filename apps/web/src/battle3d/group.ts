import { PerspectiveCamera } from "three";

/** Somebody who comes to the photograph after a battle. */
export interface Guest {
  /** Metres from the middle to the shoulder, and from the ground to the top. */
  wide: number;
  tall: number;
  leads: boolean;
  /** Birds take no place in the rows: they hang over the heads. */
  flies?: boolean;
}

/** Where they stand: metres to the side of the middle, behind the front row and over the ground. */
export interface Stand {
  side: number;
  back: number;
  up: number;
}

/** What the photographer knows about a field, metres from its middle. */
export interface Grounds {
  half: number;
  /** Whether somebody could stand there: no house, no water, no tree. */
  free(x: number, z: number): boolean;
  /** Metres to the eaves of what stands there; 0 over the bare ground. */
  tall(x: number, z: number): number;
  /** A church, a tower or a hall: the city is known by them. */
  proud(x: number, z: number): boolean;
}

/** Where the group stands, and the turn round the upright from which the eye looks at it. */
export interface Setting {
  x: number;
  z: number;
  turn: number;
  worth: number;
}

/** The eye: so high, so far from the front row, so wide open. */
const HIGH = 2.5;
const FAR = 9;
const FOV = 50;
/** The foot of the picture is left to words. */
const FOOT = 0.16;
/** The half of what is seen at every metre away: to the side of a card four wide and five high, and over the eye. */
const ASIDE = Math.tan((FOV * Math.PI) / 360) * 0.8;
const OVER = Math.tan((FOV * Math.PI) / 360) * (1 - 2 * FOOT);
/** The room the group takes behind the front row and to the sides. */
const DEEP = 7;
const WIDE = 4.5;
/** The search: steps of places and turns, and how far from the end of the battle, metres. */
const STEP = 8;
const TURNS = 16;
const AROUND = 88;

/** Few enough to know every face, many enough for an army. */
export const most = 24;

/** How many of every squad come: all squads by their size, at least one of each. */
export function sharesOf(counts: readonly number[], places = most): number[] {
  const all = counts.reduce((sum, n) => sum + n, 0);
  if (all <= places) return [...counts];
  const shares = counts.map((n) => (n > 0 ? Math.max(1, Math.floor((n / all) * places)) : 0));
  // What is left over goes to the largest squads.
  const large = counts.map((_, i) => i).sort((a, b) => (counts[b] as number) - (counts[a] as number));
  let left = places - shares.reduce((sum, n) => sum + n, 0);
  for (const i of large) if (left-- > 0) shares[i] = (shares[i] as number) + 1;
  return shares;
}

/** A line of sight that stays open. Both are metres for every metre away from the eye. */
interface Way {
  at: number;
  half: number;
}
interface One {
  g: Guest;
  i: number;
}

/** Fills one row from its middle outwards, by turns to the right and to the left; those who found room leave `rest`. */
function fill(rest: One[], far: number, first: number, ways: readonly Way[]): Array<{ one: One; side: number }> {
  const half = far * ASIDE * 0.86;
  const here: Array<{ one: One; side: number }> = [];
  const ends = { 1: first, [-1]: -first } as Record<1 | -1, number>;
  let hand: 1 | -1 = 1;
  const full = new Set<number>();
  for (let one = rest[0]; one && full.size < 2; one = rest[0]) {
    if (full.has(hand)) hand = hand === 1 ? -1 : 1;
    const takes = widthOf(one.g);
    let side = ends[hand] + (hand * takes) / 2;
    for (const way of [...ways].sort((a, b) => hand * (a.at - b.at))) {
      const least = way.half * far + one.g.wide;
      if (Math.abs(side - way.at * far) < least) side = way.at * far + hand * least;
    }
    if (Math.abs(side) + takes / 2 > half) {
      full.add(hand);
      continue;
    }
    here.push({ one, side });
    ends[hand] = side + (hand * takes) / 2;
    rest.shift();
    hand = hand === 1 ? -1 : 1;
  }
  return here;
}

/**
 * Rows as on every photograph: whoever leads in the middle in front, dogs beside them, then people, beasts and riders
 * behind. Nobody stands before the face of the first beasts, nobody hides behind the leader.
 */
export function rowsOf(guests: readonly Guest[]): Stand[] {
  const stands: Stand[] = guests.map(() => ({ side: 0, back: 0, up: 0 }));
  const all = guests.map((g, i) => ({ g, i }));
  // A flock over the heads, wider than high, thinner to the edges.
  all
    .filter(({ g }) => g.flies)
    .forEach(({ i }, k) => {
      const turn = k * 2.4;
      const far = Math.sqrt(k + 0.5) * 1.15;
      stands[i] = { side: Math.cos(turn) * far, back: 2.6 + Math.sin(turn) * 1.4, up: 3.2 + Math.sin(k * 1.7) * 0.55 };
    });

  const [leader, ...others] = all.filter(({ g }) => g.leads && !g.flies);
  const rest = [...others, ...all.filter(({ g }) => !g.leads && !g.flies)];
  const people = rest.filter(({ g }) => g.wide < LARGE).sort((a, b) => low(a.g) - low(b.g) || a.i - b.i);
  const beasts = rest.filter(({ g }) => g.wide >= LARGE);
  const ways: Way[] = leader ? [{ at: 0, half: leader.g.wide / FAR }] : [];
  // A beast alone looks out on one side, two of them on both.
  const seen = people.length > 0 ? beasts.splice(0, 2) : [];
  const asides = seen.length > 1 ? [0.25, -0.25] : [0.2];
  if (seen.length > 0) for (const at of asides) ways.push({ at, half: 0.022 });

  let back = 0;
  if (leader) stands[leader.i] = { side: 0, back: leader.g.wide * 0.6, up: 0 };
  let row = 0;
  let placed = 0;
  const line = (list: One[], open: readonly Way[]) => {
    const deep = (list[0] as One).g.wide;
    const mid = back + deep;
    const before = row === 0 && leader ? widthOf(leader.g) / 2 : (row % 2) * 0.5;
    const here = [open, []].reduce<ReturnType<typeof fill>>(
      (all, w) => (all.length > 0 ? all : fill(list, FAR + mid, before, w)),
      [],
    );
    // Somebody too large for any row stands in the middle of their own.
    if (here.length === 0) here.push({ one: list.shift() as One, side: 0 });
    // Not on parade: nobody stands exactly in line.
    for (const { one, side } of here) {
      placed++;
      stands[one.i] = { side: side + Math.sin(placed * 2.3) * 0.06, back: mid + Math.sin(placed * 4.1) * 0.1, up: 0 };
    }
    back += Math.max(...here.map(({ one }) => one.g.wide)) * 2 + 0.55;
    row++;
  };
  while (people.length > 0) line(people, ways);
  if (seen.length > 0) {
    const deep = Math.max(...seen.map(({ g }) => g.wide));
    seen.forEach(({ i }, k) => {
      stands[i] = { side: (asides[k] as number) * (FAR + back + deep), back: back + deep, up: 0 };
    });
    back += deep * 2 + 0.55;
  }
  while (beasts.length > 0) line(beasts, leader ? ways.slice(0, 1) : []);
  return stands;
}

/** Where the flag stands: beside the beasts, never before their faces. `turn` is added to the turn of the group. */
export function flagFor(
  guests: readonly Guest[],
  stands: readonly Stand[],
): Pick<Stand, "side" | "back"> & { turn: number } {
  const beasts = stands.filter((s, i) => (guests[i] as Guest).wide >= LARGE && !s.up && Math.abs(s.side) > 1);
  const [right, left] = [beasts.some((s) => s.side > 0), beasts.some((s) => s.side < 0)];
  if (right && left) return { side: -0.75, back: 5.4, turn: 0.25 };
  // The cloth flies away from the middle: the leader's face is there.
  return right ? { side: -1.6, back: 5.4, turn: Math.PI - 0.25 } : { side: 1.6, back: 5.4, turn: 0.25 };
}

/** From this half width on it is a beast or a rider, not a man. */
const LARGE = 0.62;
/** Dogs and other low ones stand before the people. */
const low = (g: Guest) => (g.tall < 1.4 ? 0 : 1);
const widthOf = (g: Guest) => g.wide * 2.2 + 0.25;

/** What is behind the group, seen from an eye: 0 is an empty field, 1 a street or a square that opens far away. */
function outlook(g: Grounds, x: number, z: number, turn: number): number {
  let worth = 0;
  let proud = false;
  for (const aside of [-0.3, -0.15, 0, 0.15, 0.3]) {
    // The eye looks against the turn it stands at.
    const [dx, dz] = [-Math.sin(turn + aside), -Math.cos(turn + aside)];
    let [best, away, known] = [0, 0, false];
    for (let d = FAR; d < g.half * 2; d += 3) {
      const [px, pz] = [x + dx * d, z + dz * d];
      if (Math.abs(px) > g.half || Math.abs(pz) > g.half) break;
      const rise = (g.tall(px, pz) - HIGH) / d;
      if (rise > best) [best, away, known] = [rise, d, g.proud(px, pz)];
    }
    // Roofs should be seen against the sky: a wall up to the edge of the picture is only a wall.
    const roofs = best < 0.03 ? 0.1 : best < OVER * 0.92 ? 1 : 0.3;
    worth += roofs + (roofs === 1 ? Math.min(1, away / 90) * 0.7 : 0);
    if (known && best < OVER && best > 0.08) proud = true;
  }
  return worth / 5 + (proud ? 0.7 : 0);
}

/**
 * The best place for a photograph around the end of the battle: room for the group and before it, the light on the
 * faces, the city behind. `sun` points to where the light comes from.
 */
export function settingFor(
  g: Grounds,
  around: { x: number; z: number },
  sun: { x: number; y: number; z: number },
): Setting | null {
  let best: Setting | null = null;
  const flat = Math.hypot(sun.x, sun.z) || 1;
  /** Whether a house takes the light from that place. */
  const shaded = (x: number, z: number) => {
    for (let d = 3; d < 70; d += 4) {
      if (g.tall(x + (sun.x / flat) * d, z + (sun.z / flat) * d) * 1.25 > (sun.y / flat) * d + 1.4) return true;
    }
    return false;
  };
  const clear = (x: number, z: number, turn: number) => {
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    // Along the way of the eye and behind the front row; the way grows as wide as the group.
    for (let d = -DEEP; d <= FAR + 1; d += 1.5) {
      const half = d <= 0 ? WIDE : WIDE * (1 - d / (FAR + 3));
      for (const side of [0, -half, half, -half / 2, half / 2]) {
        const [px, pz] = [x + sin * d + cos * side, z + cos * d - sin * side];
        if (Math.abs(px) > g.half - 2 || Math.abs(pz) > g.half - 2 || !g.free(px, pz)) return false;
      }
    }
    return true;
  };
  for (let i = -Math.ceil(AROUND / STEP); i <= AROUND / STEP; i++) {
    for (let j = -Math.ceil(AROUND / STEP); j <= AROUND / STEP; j++) {
      const [x, z] = [around.x + i * STEP, around.z + j * STEP];
      const away = Math.hypot(i, j) * STEP;
      if (away > AROUND || !g.free(x, z)) continue;
      const dark = shaded(x, z);
      for (let k = 0; k < TURNS; k++) {
        const turn = (k / TURNS) * Math.PI * 2;
        if (!clear(x, z, turn)) continue;
        const lit = dark ? -1.6 : (Math.sin(turn) * sun.x + Math.cos(turn) * sun.z) / flat;
        const eye = [x + Math.sin(turn) * FAR, z + Math.cos(turn) * FAR] as const;
        const worth = outlook(g, eye[0], eye[1], turn) + lit * 0.3 - away * 0.003;
        if (!best || worth > best.worth) best = { x, z, turn, worth };
      }
    }
  }
  return best;
}

/** The eye before the group; it looks straight ahead, so houses stand upright. */
export function groupEye(at: Setting, width: number, height: number): PerspectiveCamera {
  const eye = new PerspectiveCamera(FOV, width / height, 0.3, 2000);
  eye.position.set(at.x + Math.sin(at.turn) * FAR, HIGH, at.z + Math.cos(at.turn) * FAR);
  eye.rotation.y = at.turn;
  eye.setViewOffset(width, height, 0, FOOT * height, width, height);
  eye.updateMatrixWorld();
  return eye;
}

/** A stand in the row on the field. */
export function placeOf(at: Setting, stand: Pick<Stand, "side" | "back">): { x: number; z: number } {
  const [sin, cos] = [Math.sin(at.turn), Math.cos(at.turn)];
  return { x: at.x - sin * stand.back + cos * stand.side, z: at.z - cos * stand.back - sin * stand.side };
}
