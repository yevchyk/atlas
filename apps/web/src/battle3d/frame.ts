/** A place on the ground, metres from the middle of the field. */
export interface Spot {
  x: number;
  z: number;
}

/** What the eye sees the field through. */
export interface Lens {
  /** Where the camera looks, radians. */
  turn: number;
  /** The angle from the top of the screen to its bottom, radians. */
  tall: number;
  /** Width of the screen by its height. */
  aspect: number;
  /** The share of the height that no panel covers. */
  free: number;
  /** The share of it that a flag over the men takes: whoever stands furthest needs that much room above. */
  flag?: number;
}

const margin = { near: 60, alone: 74, apart: 92, along: 26, across: 26, close: 52, fight: 18 };

/**
 * Where the eye goes to see a squad together with whom it has to fear: close enough to tell faces of friends from
 * those of enemies, never higher than `most`. When the two do not fit even from there, the eye stays low, the own
 * squad stands at one edge of the screen and the enemy is somewhere behind the other.
 */
export function frameOf(own: Spot, foe: Spot | null, lens: Lens, most = 180): Spot & { far: number } {
  if (!foe) return { ...own, far: margin.alone };
  const [dx, dz] = [foe.x - own.x, foe.z - own.z];
  const [sin, cos] = [Math.sin(lens.turn), Math.cos(lens.turn)];
  const across = Math.abs(dx * cos - dz * sin);
  const along = Math.abs(dx * sin + dz * cos);
  /** Metres of ground on the screen for every metre the camera is away. */
  // It looks down at a slant, so a little more fits along than across.
  const high = 2 * Math.tan(lens.tall / 2) * lens.free * 1.12;
  const wide = 2 * Math.tan(lens.tall / 2) * lens.aspect;
  const wanted = Math.max((along + margin.along) / high, (across + margin.across) / wide);
  const far = wanted > most ? margin.apart : Math.max(margin.near, wanted);
  // How much of the way between the two the screen holds when the own squad stands at its edge.
  const fits = Math.min(
    1,
    along > 0 ? Math.max(0, high * far - margin.along) / along : 1,
    across > 0 ? Math.max(0, wide * far - margin.across) / across : 1,
  );
  return { x: own.x + (dx * fits) / 2, z: own.z + (dz * fits) / 2, far };
}

/**
 * Where the eye goes to see a fight: everybody given, from no higher than `most`. The first two are the ones who
 * matter; when not all fit, only they are shown.
 */
export function frameAll(spots: readonly Spot[], lens: Lens, most: number): Spot & { far: number } {
  const [own, foe] = spots;
  if (!own) return { x: 0, z: 0, far: margin.alone };
  const [sin, cos] = [Math.sin(lens.turn), Math.cos(lens.turn)];
  const across = spots.map((p) => p.x * cos - p.z * sin);
  const along = spots.map((p) => p.x * sin + p.z * cos);
  const [l, r, t, b] = [Math.min(...across), Math.max(...across), Math.min(...along), Math.max(...along)];
  const flag = lens.flag ?? 0;
  const high = 2 * Math.tan(lens.tall / 2) * (lens.free - flag) * 1.12;
  const wide = 2 * Math.tan(lens.tall / 2) * lens.aspect;
  const wanted = Math.max((b - t + margin.along) / high, (r - l + margin.fight) / wide);
  if (wanted > most) return frameOf(own, foe ?? null, lens, most);
  const far = Math.max(margin.close, wanted);
  const [mx, mz] = [(l + r) / 2, (t + b) / 2 - Math.tan(lens.tall / 2) * flag * 1.12 * far];
  return { x: mx * cos + mz * sin, z: mz * cos - mx * sin, far };
}

/** These, and with them as many of the others, the first ones first, as one picture from no higher than `most` holds. */
export function company(spots: readonly Spot[], others: readonly Spot[], lens: Lens, most: number): Spot[] {
  const all = [...spots];
  for (const s of others) if (frameAll([...all, s], lens, Number.POSITIVE_INFINITY).far <= most) all.push(s);
  return all;
}

/**
 * Where the eye goes when an enemy is too far to be shown with the own line: the line keeps to the near edge of the
 * picture, and the rest of it is the field the enemy will come over.
 */
export function before(own: readonly Spot[], foes: readonly Spot[], lens: Lens, most: number): Spot & { far: number } {
  const line = frameAll(own, lens, Number.POSITIVE_INFINITY);
  const far = Math.max(line.far, most);
  if (foes.length === 0) return { ...line, far };
  const mean = (of: "x" | "z") => foes.reduce((sum, p) => sum + p[of], 0) / foes.length;
  const [dx, dz] = [mean("x") - line.x, mean("z") - line.z];
  const [sin, cos] = [Math.sin(lens.turn), Math.cos(lens.turn)];
  const [across, along] = [dx * cos - dz * sin, dx * sin + dz * cos];
  // Free room beside and behind the line at this height, half of it on each side.
  const high = 2 * Math.tan(lens.tall / 2) * lens.free * 1.12;
  const wide = 2 * Math.tan(lens.tall / 2) * lens.aspect;
  const room = far - line.far;
  const step = (way: number, half: number) => Math.sign(way) * Math.min(Math.abs(way) / 2, half);
  const [r, d] = [step(across, (wide * room) / 2), step(along, (high * room) / 2)];
  return { x: line.x + r * cos + d * sin, z: line.z - r * sin + d * cos, far };
}

/** Whether an eye that hangs over `at` sees all of these with room to spare: then there is nothing to go after. */
export function holds(at: Spot, far: number, spots: readonly Spot[], lens: Lens): boolean {
  const [sin, cos] = [Math.sin(lens.turn), Math.cos(lens.turn)];
  const high = 2 * Math.tan(lens.tall / 2) * lens.free * far;
  const wide = 2 * Math.tan(lens.tall / 2) * lens.aspect * far;
  return spots.every((p) => {
    const [dx, dz] = [p.x - at.x, p.z - at.z];
    return Math.abs(dx * cos - dz * sin) < wide * 0.4 && Math.abs(dx * sin + dz * cos) < high * 0.4;
  });
}

/** Where a sign stands that shows the way to something out of sight: at the edge of the free part of the screen. */
export function edgeOf(
  from: Spot,
  to: Spot,
  turn: number,
  box: { left: number; right: number; top: number; bottom: number },
): { x: number; y: number; angle: number } {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  const [right, down] = [dx * cos - dz * sin, dx * sin + dz * cos];
  const [w, h] = [(box.right - box.left) / 2, (box.bottom - box.top) / 2];
  const k = Math.min(w / Math.max(1e-6, Math.abs(right)), h / Math.max(1e-6, Math.abs(down)));
  return { x: box.left + w + right * k, y: box.top + h + down * k, angle: Math.atan2(down, right) };
}
