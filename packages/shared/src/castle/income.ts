import type { Building, ResourceId } from "../content/schemas";
import { type Amounts, accrue } from "../economy/outposts";
import { type BuildingLevels, type Construction, settleConstruction } from "./buildings";

const HOUR = 3_600_000;

/** Resources per day the castle's buildings bring in at these levels. */
export function castleIncome(all: readonly Building[], levels: BuildingLevels): Amounts {
  const income: Amounts = {};
  for (const building of all) {
    const level = levels[building.id] ?? 0;
    const data = level > 0 ? building.levels[level - 1] : undefined;
    for (const [resource, perDay] of Object.entries(data?.income ?? {}) as Array<[ResourceId, number]>) {
      income[resource] = (income[resource] ?? 0) + perDay;
    }
  }
  return income;
}

/** The castle's storage cap: the base, raised by any building whose level sets a bigger cap. */
export function castleStorage(all: readonly Building[], levels: BuildingLevels, base: Amounts): Amounts {
  const caps: Amounts = { ...base };
  for (const building of all) {
    const level = levels[building.id] ?? 0;
    const data = level > 0 ? building.levels[level - 1] : undefined;
    for (const [resource, cap] of Object.entries(data?.storage ?? {}) as Array<[ResourceId, number]>) {
      caps[resource] = Math.max(caps[resource] ?? 0, cap);
    }
  }
  return caps;
}

const perHour = (perDay: Amounts): Amounts =>
  Object.fromEntries(Object.entries(perDay).map(([resource, amount]) => [resource, (amount ?? 0) / 24])) as Amounts;

export interface CastleTimeline {
  levels: BuildingLevels;
  running: Construction[];
  finished: Construction[];
  stored: Amounts;
  /** Per day, at the current levels. */
  income: Amounts;
  caps: Amounts;
  /** When the storage is full at the current levels, or null if nothing is coming in. */
  fullAt: number | null;
}

/**
 * Lazy time for the whole castle: replays income from `accruedAt` to `now`, switching to the new rate
 * and cap the moment each construction finishes, so a town hall finished at 3 a.m. pays more from 3 a.m.
 */
export function runCastle(input: {
  all: readonly Building[];
  levels: BuildingLevels;
  queue: readonly Construction[];
  stored: Amounts;
  accruedAt: number;
  now: number;
  baseStorage: Amounts;
}): CastleTimeline {
  const { all, baseStorage, now } = input;
  const settled = settleConstruction(input.levels, input.queue, now);
  let levels: BuildingLevels = { ...input.levels };
  let stored: Amounts = { ...input.stored };
  let from = input.accruedAt;
  // settleConstruction returns finished jobs in finishing order.
  for (const job of settled.finished) {
    if (job.finishesAt > from) {
      stored = accrue(
        stored,
        perHour(castleIncome(all, levels)),
        (job.finishesAt - from) / HOUR,
        castleStorage(all, levels, baseStorage),
      );
      from = job.finishesAt;
    }
    levels = { ...levels, [job.building]: Math.max(levels[job.building] ?? 0, job.level) };
  }
  const income = castleIncome(all, levels);
  const caps = castleStorage(all, levels, baseStorage);
  if (now > from) stored = accrue(stored, perHour(income), (now - from) / HOUR, caps);
  return {
    levels,
    running: settled.running,
    finished: settled.finished,
    stored,
    income,
    caps,
    fullAt: fullAt(stored, income, caps, now),
  };
}

function fullAt(stored: Amounts, income: Amounts, caps: Amounts, now: number): number | null {
  let latest = -1;
  for (const [resource, perDay] of Object.entries(income) as Array<[ResourceId, number]>) {
    if (perDay <= 0) continue;
    const missing = Math.max(0, (caps[resource] ?? 0) - (stored[resource] ?? 0));
    latest = Math.max(latest, (missing / perDay) * 24 * HOUR);
  }
  return latest < 0 ? null : now + latest;
}
