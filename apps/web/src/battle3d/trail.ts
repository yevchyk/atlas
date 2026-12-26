/** A finger comes so long after the eye has chosen, milliseconds; and so far from the flag it may land, pixels. */
const LATE_MS = 800;
const NEAR = 26;

/**
 * Where things that move on the screen were in the last moment. Whoever aims at a flag touches the place where they
 * saw it; by then the squad has walked on, or the field has moved under the finger.
 */
export class Trail {
  private steps: Array<{ id: string; x: number; y: number; at: number }> = [];

  /** Forgets what is too old to be meant. */
  turn(now: number): void {
    this.steps = this.steps.filter((s) => now - s.at < LATE_MS);
  }

  leave(id: string, x: number, y: number, now: number): void {
    this.steps.push({ id, x, y, at: now });
  }

  /** Who was under this pixel a moment ago; the latest of them. */
  was(x: number, y: number, now: number): string | null {
    return this.steps.filter((s) => now - s.at < LATE_MS && Math.hypot(s.x - x, s.y - y) < NEAR).at(-1)?.id ?? null;
  }
}
