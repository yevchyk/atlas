interface Pixel {
  x: number;
  y: number;
}

/** Half of a bubble, and how high over its point the face of the player is, pixels. */
const HALF = 24;
const FACE = 32;
/** From the middle of a bubble to the middle of the face, with a little air between them, pixels. */
export const APART = 50;

/** How far a bubble of goods goes aside when its mill stands where the player does: the face is not covered, pixels. */
export function aside(mill: Pixel, me: Pixel, lift: number): number {
  const [x, y] = [mill.x - me.x, mill.y - lift - HALF - (me.y - FACE)];
  if (Math.hypot(x, y) >= APART) return 0;
  // Just so far that the two circles touch.
  const free = Math.sqrt(APART * APART - y * y);
  return x < 0 ? -free - x : free - x;
}
