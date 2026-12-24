/**
 * Counts attempts in memory: enough for one process, and nothing about them is stored. A window starts with the
 * first attempt of a key and forgets it when it ends.
 */
export class RateLimit {
  private readonly seen = new Map<string, { count: number; until: number }>();

  constructor(
    private readonly most: number,
    private readonly windowMs: number,
  ) {}

  /** Counts one more attempt. Seconds to wait when there were too many, null when it may go on. */
  hit(key: string, now = Date.now()): number | null {
    if (this.seen.size > 10_000) this.sweep(now);
    const entry = this.seen.get(key);
    if (!entry || entry.until <= now) {
      this.seen.set(key, { count: 1, until: now + this.windowMs });
      return null;
    }
    entry.count += 1;
    return entry.count > this.most ? Math.ceil((entry.until - now) / 1000) : null;
  }

  /** A good attempt wipes the bad ones before it. */
  forget(key: string): void {
    this.seen.delete(key);
  }

  private sweep(now: number): void {
    for (const [key, entry] of this.seen) if (entry.until <= now) this.seen.delete(key);
  }
}
