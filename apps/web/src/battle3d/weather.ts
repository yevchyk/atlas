import { cellAt, type FieldGrid, type FieldView, ground } from "@atlas/battle/field";
import type { Puffs } from "./puffs";
import type { Traces } from "./traces";

type Zone = FieldView["zones"][number];

/** Where a burning stone comes from, metres from the place it hits. */
const fall = { x: 9, y: 27, z: 5 } as const;
/** Seconds it is in the air: as long as its picture lives. */
const flight = 0.65;

/** What the charms do to a place: a rain of fire, a fog. */
export class Weather {
  private falling: { x: number; z: number; left: number }[] = [];

  constructor(
    private readonly half: number,
    private readonly grid: FieldGrid,
    private readonly puffs: Puffs,
    /** Comes after the city is built. */
    private readonly traces: () => Traces | null,
  ) {}

  update(zones: readonly Zone[], dt: number): void {
    for (const z of zones) {
      if (z.kind === "fire-rain") this.rain(z, dt);
      else if (z.kind === "fog") this.around(z, 7 * dt, (x, y) => this.puffs.add("fog", x, 1.4, y, [0.5, 0, 0.2]));
    }
    this.falling = this.falling.filter((f) => {
      f.left -= dt;
      if (f.left > 0) return true;
      this.hit(f.x, f.z);
      return false;
    });
  }

  private rain(z: Zone, dt: number): void {
    this.around(z, 9 * dt, (x, y) => {
      this.falling.push({ x, z: y, left: flight });
      const push = [-fall.x / flight, -fall.y / flight, -fall.z / flight] as const;
      this.puffs.add("meteor", x + fall.x, fall.y + 1.6, y + fall.z, push, 0.8 + Math.random() * 0.4);
    });
    this.around(z, 16 * dt, (x, y) => {
      if (this.burns(x, y)) this.puffs.add("flame", x, 0.05, y, [0, 0, 0], 0.7 + Math.random() * 0.7);
    });
    this.around(z, 5 * dt, (x, y) => this.puffs.add("smoke", x, 2.2, y, [0.8, 1.4, 0.4], 0.9));
  }

  /** Water does not, and a roof is too high to see it. */
  private burns(x: number, z: number): boolean {
    const kind = this.grid.ground[cellAt(this.grid, { x: (x + this.half) * 100, y: (z + this.half) * 100 })];
    return kind !== ground.water && kind !== ground.building;
  }

  private hit(x: number, z: number): void {
    if (!this.burns(x, z)) {
      this.puffs.burst("hearth", 3, x, 0.4, z, 1.6);
      return;
    }
    this.puffs.add("blast", x, 0.05, z);
    this.puffs.burst("spark", 4, x, 0.5, z, 5);
    this.puffs.burst("clod", 2, x, 0.4, z, 2.4);
    for (let i = 0; i < 2; i++)
      this.puffs.add("flame", x + (Math.random() - 0.5) * 1.6, 0.05, z + (Math.random() - 0.5) * 1.6);
    if (Math.random() < 0.5) this.traces()?.leave("scorch", x, z, 3 + Math.random() * 2.4);
  }

  /** So many times on average, somewhere inside the circle. */
  private around(z: Zone, times: number, then: (x: number, y: number) => void): void {
    const [x, y, r] = [z.at.x / 100 - this.half, z.at.y / 100 - this.half, z.size / 100];
    for (let n = times; n > 0; n--) {
      if (Math.random() >= n) continue;
      const a = Math.random() * 6.283;
      const s = Math.sqrt(Math.random()) * r;
      then(x + Math.cos(a) * s, y + Math.sin(a) * s);
    }
  }
}
