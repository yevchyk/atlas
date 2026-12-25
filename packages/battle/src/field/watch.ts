import { type FieldMap, type FieldScenario, seedFromString } from "@atlas/shared";
import { commandSide } from "./commander";
import { formatOf, stepField } from "./engine";
import type { FieldGrid } from "./grid";
import { giveOrder } from "./orders";
import { startScenario } from "./scenario";
import {
  type FieldBattle,
  type FieldContext,
  type FieldEvent,
  type FieldSide,
  type OpenBattle,
  otherSide,
} from "./types";

/** What a player may see: no random generator, no orders and purse of the other side. */
export type FieldView = OpenBattle;

export function viewField(battle: FieldBattle, side: FieldSide): FieldView {
  const { rng: _hidden, ...open } = structuredClone(battle);
  const foe = otherSide(side);
  for (const s of open.squads) {
    if (s.side !== foe) continue;
    // Plans stay secret; what a squad visibly does (moves, fights, shoots) does not.
    s.order = { kind: "none" };
    s.condition = null;
    s.way = [];
    s.wayTo = null;
    s.post = { x: s.x, y: s.y };
  }
  // A trap is seen only once it has gone off.
  open.structures = open.structures.filter((t) => t.kind !== "trap" || t.side === side || t.spent);
  open.sides[foe] = { ...open.sides[foe], points: 0, mana: 0, spent: 0 };
  open.waiting = open.waiting.filter((w) => w.side === side);
  return open;
}

/** Ticks that have passed on the clock: lets the server play them only when somebody looks. */
export function ticksDue(battle: FieldBattle, startedAt: number, now: number, tickSeconds: number): number {
  return Math.max(0, Math.floor((now - startedAt) / (tickSeconds * 1000)) - battle.tick);
}

/** Plays up to `ticks` ticks; sides without a player are led by the commander. */
export function playField(
  battle: FieldBattle,
  grid: FieldGrid,
  context: FieldContext,
  ticks: number,
  bots: readonly FieldSide[],
  onTick?: (events: FieldEvent[]) => boolean | undefined,
): void {
  for (let i = 0; i < ticks && battle.phase !== "over"; i++) {
    for (const side of bots) {
      const order = commandSide(battle, side, grid, context);
      if (order) giveOrder(battle, side, order, context);
    }
    const events = stepField(battle, grid, context);
    if (onTick?.(events) === true) return;
  }
}

/** So many ticks are played at one step of a battle nobody leads. */
const BREATH = 4;

/**
 * A battle both sides of which follow their doctrines, from the first tick to the last. It goes step by step, so
 * that whoever plays it can let others have their turn in between.
 */
export function* playAlone(
  map: FieldMap,
  scenario: FieldScenario,
  context: FieldContext,
  id: string,
  seed: number,
): Generator<undefined, FieldBattle, undefined> {
  const { battle, grid } = startScenario(map, scenario, context, id, seed);
  while (battle.phase !== "over") {
    playField(battle, grid, context, BREATH, ["attacker", "defender"]);
    yield undefined;
  }
  return battle;
}

/** The nights a watchman plays in his head. None of them is the one that comes: that one has a seed of its own. */
export const rehearsalSeed = (i: number): number => seedFromString(`rehearsal:${i}`);

/** How often the castle holds, tried so many times; the watchman may give up after so many `losses`. Step by step. */
export function* rehearse(
  map: FieldMap,
  night: FieldScenario,
  context: FieldContext,
  tries: number,
  losses = tries,
): Generator<undefined, number, undefined> {
  let held = 0;
  for (let i = 0; i < tries && i - held < losses; i++) {
    const battle = yield* playAlone(map, night, context, "night", rehearsalSeed(i));
    if (battle.winner !== "attacker") held += 1;
  }
  return held;
}

/** Things worth waking a player up for. */
const important = (e: FieldEvent, own: ReadonlySet<string>) =>
  e.type === "over" ||
  e.type === "breach" ||
  ((e.type === "shaken" || e.type === "fled" || e.type === "dead" || e.type === "condition") && own.has(e.squad));

/** What of the last tick a player of `side` may hear: the enemy's standing conditions are its own secret. */
export function heardBy(battle: Pick<FieldBattle, "squads">, side: FieldSide, events: FieldEvent[]): FieldEvent[] {
  const own = new Set(battle.squads.filter((s) => s.side === side).map((s) => s.id));
  return events.filter((e) => e.type !== "condition" || own.has(e.squad));
}

const weight: Partial<Record<FieldEvent["type"], number>> = {
  over: 6,
  breach: 5,
  dead: 4,
  fled: 3,
  shaken: 2,
  condition: 1,
};

/** The event worth waking the player of `side` up for, if there is one: the heaviest, the end above all. */
export function worthTelling(
  battle: Pick<FieldBattle, "squads">,
  side: FieldSide,
  events: readonly FieldEvent[],
): FieldEvent | null {
  const own = new Set(battle.squads.filter((s) => s.side === side).map((s) => s.id));
  let best: FieldEvent | null = null;
  for (const e of events) {
    if (important(e, own) && (weight[e.type] ?? 0) > (best ? (weight[best.type] ?? 0) : 0)) best = e;
  }
  return best;
}

/**
 * Looks ahead without new orders: how many ticks until something the player should know about.
 * The server sets its timer by this and forgets the forecast when an order comes. Before the tick `from`
 * only the end of the battle counts.
 */
export function forecast(
  battle: FieldBattle,
  grid: FieldGrid,
  context: FieldContext,
  side: FieldSide,
  bots: readonly FieldSide[],
  from = 0,
): { ticks: number; event: FieldEvent } | null {
  const copy = structuredClone(battle);
  const own = new Set(copy.squads.filter((s) => s.side === side).map((s) => s.id));
  const found: FieldEvent[] = [];
  const limit = formatOf(context.rules, copy.format).maxTicks;
  playField(copy, grid, context, limit, bots, (events) => {
    found.push(...events.filter((e) => e.type === "over" || (copy.tick >= from && important(e, own))));
    return found.length > 0;
  });
  const [event] = found;
  return event ? { ticks: copy.tick - battle.tick, event } : null;
}
