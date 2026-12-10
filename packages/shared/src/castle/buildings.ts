import type { Building } from "../content/schemas";
import type { WalletChanges } from "../economy/wallet";

/** A building level under construction. Times are ms since epoch, in game time. */
export interface Construction {
  building: string;
  /** The level it will have when done. */
  level: number;
  startedAt: number;
  finishesAt: number;
}

/** Levels of a castle's buildings; a missing building is level 0 (not built). */
export type BuildingLevels = Record<string, number>;

export interface ConstructionRules {
  /** How many buildings may be under construction at once. */
  parallel: number;
  /** Share of the cost given back when a construction is cancelled. */
  cancelRefundShare: number;
}

/**
 * Lazy time: a construction whose time is up counts as built, whether or not anything ran then.
 * Returns the levels with those counted, and what is still being built.
 */
export function settleConstruction(
  levels: BuildingLevels,
  queue: readonly Construction[],
  now: number,
): { levels: BuildingLevels; running: Construction[]; finished: Construction[] } {
  const settled = { ...levels };
  const running: Construction[] = [];
  const finished: Construction[] = [];
  for (const item of [...queue].sort((a, b) => a.finishesAt - b.finishesAt)) {
    if (item.finishesAt <= now) {
      settled[item.building] = Math.max(settled[item.building] ?? 0, item.level);
      finished.push(item);
    } else {
      running.push(item);
    }
  }
  return { levels: settled, running, finished };
}

/** Buildings a castle of `faction` can have: the common ones and its faction's own. */
export function buildingsFor(faction: string, all: readonly Building[]): Building[] {
  return all.filter((b) => !b.faction || b.faction === faction);
}

export type BuildProblem = "unknown_building" | "max_level" | "requirements" | "busy" | "already_building";

export interface BuildPlan {
  building: string;
  level: number;
  cost: WalletChanges;
  minutes: number;
}

/**
 * Whether the next level of `buildingId` can start now. `levels` must already be settled.
 * `missing` lists required buildings and the level each still needs.
 */
export function planBuild(
  buildingId: string,
  faction: string,
  all: readonly Building[],
  levels: BuildingLevels,
  running: readonly Construction[],
  rules: ConstructionRules,
): { plan: BuildPlan; problem: null } | { plan: BuildPlan | null; problem: BuildProblem; missing?: BuildingLevels } {
  const building = buildingsFor(faction, all).find((b) => b.id === buildingId);
  if (!building) return { plan: null, problem: "unknown_building" };
  const current = levels[buildingId] ?? 0;
  const next = building.levels[current];
  if (!next) return { plan: null, problem: "max_level" };
  const plan: BuildPlan = { building: buildingId, level: current + 1, cost: { ...next.cost }, minutes: next.minutes };
  if (running.some((item) => item.building === buildingId)) return { plan, problem: "already_building" };
  const missing: BuildingLevels = {};
  for (const [id, needed] of Object.entries(next.requires)) {
    if ((levels[id] ?? 0) < needed) missing[id] = needed;
  }
  if (Object.keys(missing).length > 0) return { plan, problem: "requirements", missing };
  if (running.length >= rules.parallel) return { plan, problem: "busy" };
  return { plan, problem: null };
}

/** What a cancelled construction gives back: the refund share of each resource, rounded down. */
export function cancelRefund(cost: WalletChanges, share: number): WalletChanges {
  const refund: WalletChanges = {};
  for (const [resource, amount] of Object.entries(cost) as Array<[keyof WalletChanges, number]>) {
    const back = Math.floor(amount * share);
    if (back > 0) refund[resource] = back;
  }
  return refund;
}

/** One building as the castle screen shows it. */
export interface BuildingStatus {
  id: string;
  name: string;
  description: string;
  level: number;
  maxLevel: number;
  /** The level being built now, if any. */
  construction: { level: number; startedAt: string; finishesAt: string } | null;
  /** The next level, or null at the top. */
  next: { level: number; cost: WalletChanges; minutes: number; requires: BuildingLevels } | null;
  /** Why the next level cannot start now (null: it can, resources permitting). */
  problem: BuildProblem | null;
  missing: BuildingLevels;
  /** Damaged in a siege: stands, but does not work until repaired (issue C9). */
  damaged?: boolean;
  /** What a repair costs, when damaged. */
  repairCost?: WalletChanges;
}

/** The castle's buildings with what can be built next. `levels` and `running` must be settled. */
export function buildingStatuses(
  faction: string,
  all: readonly Building[],
  levels: BuildingLevels,
  running: readonly Construction[],
  rules: ConstructionRules,
): BuildingStatus[] {
  return buildingsFor(faction, all).map((building) => {
    const level = levels[building.id] ?? 0;
    const next = building.levels[level];
    const busy = running.find((item) => item.building === building.id);
    const check = planBuild(building.id, faction, all, levels, running, rules);
    return {
      id: building.id,
      name: building.name,
      description: building.description,
      level,
      maxLevel: building.levels.length,
      construction: busy
        ? {
            level: busy.level,
            startedAt: new Date(busy.startedAt).toISOString(),
            finishesAt: new Date(busy.finishesAt).toISOString(),
          }
        : null,
      next: next
        ? { level: level + 1, cost: { ...next.cost }, minutes: next.minutes, requires: { ...next.requires } }
        : null,
      problem: check.problem,
      missing: (check.problem === "requirements" && check.missing) || {},
    };
  });
}

/**
 * A building level's cost and time after the player's hero effects (issue H2): `build-cost` and
 * `build-time` take a share off. Costs round to whole units, times to whole minutes.
 */
export function withBuildEffects(
  cost: WalletChanges,
  minutes: number,
  effects: { "build-cost"?: number; "build-time"?: number },
): { cost: WalletChanges; minutes: number } {
  const costShare = Math.min(1, Math.max(0, effects["build-cost"] ?? 0));
  const timeShare = Math.min(1, Math.max(0, effects["build-time"] ?? 0));
  const discounted: WalletChanges = {};
  for (const [resource, amount] of Object.entries(cost) as Array<[keyof WalletChanges, number]>) {
    discounted[resource] = Math.round(amount * (1 - costShare));
  }
  return { cost: discounted, minutes: Math.round(minutes * (1 - timeShare)) };
}
