import type { FieldRules, SpellId } from "@atlas/shared";
import { knowsSpell, manaOf } from "./gifts";
import { distance } from "./math";
import { skillAims, skillOf, skillRests } from "./skills";
import type { FieldBattle, FieldContext, FieldOrder, FieldSide, OpenBattle, Squad } from "./types";

export type OrderProblem =
  | "battle-over"
  | "no-points"
  | "no-mana"
  | "no-squad"
  | "not-yours"
  | "fleeing"
  | "engaged"
  | "not-engaged"
  | "too-many"
  | "too-far"
  | "too-long"
  | "no-target"
  | "no-hero"
  | "unknown-spell"
  | "not-fleeing"
  | "bad-aim"
  | "no-skill"
  | "resting"
  | "nobody-near";

export const squadOf = (battle: Pick<FieldBattle, "squads">, id: string): Squad | undefined =>
  battle.squads.find((s) => s.id === id);
export const inLine = (s: Squad): boolean => s.status === "line";

/** How it is with the zeal of a squad: strong blows still in it, or ticks until a word can light it again. */
export const zealOf = (battle: Pick<OpenBattle, "tick">, s: Squad): { blows: number; rests: number } => {
  const blows = s.zeal?.blows ?? 0;
  return { blows, rests: blows > 0 ? 0 : Math.max(0, (s.zeal?.again ?? 0) - battle.tick) };
};

/** Whether an order to strike would light this squad: a hero leads the army, and it has rested since the last time. */
export const zealReady = (battle: Pick<OpenBattle, "squads" | "tick">, s: Squad): boolean => {
  const { blows, rests } = zealOf(battle, s);
  return blows === 0 && rests === 0 && battle.squads.some((h) => h.side === s.side && h.hero && inLine(h));
};

/** Heroes in line who can cast this. */
const casters = (battle: OpenBattle, side: FieldSide, spell: SpellId): Squad[] =>
  battle.squads.filter((s) => s.side === side && s.hero && inLine(s) && knowsSpell(s.hero, spell));

/** Mana a spell takes from this side now: a hero with a gift for it needs less. */
export function spellCost(battle: OpenBattle, side: FieldSide, spell: SpellId, rules: FieldRules): number {
  const heroes = casters(battle, side, spell);
  return heroes.reduce((least, s) => Math.min(least, manaOf(s.hero, spell, rules)), manaOf(null, spell, rules));
}

/** Command points an order costs. */
export function orderCost(order: FieldOrder, rules: FieldRules): number {
  const { costs } = rules.command;
  if (order.type === "cast") return costs.cast;
  if (order.type === "disengage") return costs.disengage;
  if (order.type === "rally") return costs.rally;
  const base = order.squads.length > 1 ? costs.group : costs[order.type];
  if (order.type === "skill") return base;
  return base + (order.condition ? costs.condition : 0);
}

/** The squad has been told to use its skill already, and the next tick has not come yet. */
export const said = (battle: Pick<OpenBattle, "waiting">, id: string): boolean =>
  battle.waiting.some((w) => w.order.type === "skill" && w.order.squads.includes(id));

/** Why an order cannot be given right now; null when it can. */
export function orderProblem(
  battle: OpenBattle,
  side: FieldSide,
  order: FieldOrder,
  context: FieldContext,
): OrderProblem | null {
  const { rules, troops } = context;
  if (battle.phase === "over") return "battle-over";
  const own = battle.sides[side];
  if (own.points < orderCost(order, rules)) return "no-points";
  if (order.type === "cast") {
    const spell = rules.spells[order.spell];
    if (!spell) return "bad-aim";
    if (own.mana < spellCost(battle, side, order.spell, rules)) return "no-mana";
    if (spell.aim === "place" && !order.at) return "bad-aim";
    if (spell.aim === "own-squad") {
      const squad = order.squad ? squadOf(battle, order.squad) : undefined;
      if (!squad || squad.side !== side || squad.status === "dead" || squad.status === "gone") return "bad-aim";
    }
    if (!battle.squads.some((s) => s.side === side && s.hero && inLine(s))) return "no-hero";
    const heroes = casters(battle, side, order.spell);
    if (heroes.length === 0) return "unknown-spell";
    const at = order.at ?? (order.squad ? squadOf(battle, order.squad) : undefined);
    return !at || heroes.some((h) => distance(h, at) <= rules.mana.reach) ? null : "too-far";
  }
  if (order.squads.length === 0) return "no-squad";
  // A horn is heard all over the field: how to stand is told to everybody at once.
  const horn = order.type === "stance";
  if (!horn && order.squads.length > rules.command.groupMax) return "too-many";
  const squads: Squad[] = [];
  for (const id of order.squads) {
    const squad = squadOf(battle, id);
    if (!squad || squad.status === "dead" || squad.status === "gone") return "no-squad";
    if (squad.side !== side) return "not-yours";
    squads.push(squad);
  }
  const first = squads[0] as Squad;
  if (!horn && squads.some((s) => distance(s, first) > rules.command.groupReach)) return "too-far";
  if (order.type === "rally") {
    if (squads.some((s) => s.status !== "fleeing")) return "not-fleeing";
    const near = (s: Squad) =>
      battle.squads.some((h) => h.side === side && h.hero && inLine(h) && distance(h, s) <= rules.morale.heroReach);
    return squads.every(near) ? null : "no-hero";
  }
  if (squads.some((s) => s.status === "fleeing")) return "fleeing";
  if (order.type === "skill") {
    for (const s of squads) {
      const skill = skillOf(troops[s.troop], rules);
      if (!skill) return "no-skill";
      if (skillRests(battle, s) > 0 || said(battle, s.id)) return "resting";
      if (!skillAims(battle, s, skill, context, order.target)) return "nobody-near";
    }
    return null;
  }
  if (order.type === "disengage") {
    if (order.path.length === 0) return "bad-aim";
    if (order.path.length > rules.command.maxWaypoints) return "too-long";
    return squads.some((s) => s.fighting) ? null : "not-engaged";
  }
  if (order.type === "move") {
    if (order.path.length === 0) return "bad-aim";
    if (order.path.length > rules.command.maxWaypoints) return "too-long";
    if (squads.some((s) => s.fighting)) return "engaged";
  }
  if (order.type === "attack") {
    const target = squadOf(battle, order.target);
    if (!target || target.side === side || target.status === "dead" || target.status === "gone") return "no-target";
  }
  return null;
}

/** Takes the points and queues the order for the next tick. */
export function giveOrder(
  battle: OpenBattle,
  side: FieldSide,
  order: FieldOrder,
  context: FieldContext,
): OrderProblem | null {
  const problem = orderProblem(battle, side, order, context);
  if (problem) return problem;
  const own = battle.sides[side];
  const cost = orderCost(order, context.rules);
  own.points -= cost;
  own.spent += cost;
  if (order.type === "cast") own.mana -= spellCost(battle, side, order.spell, context.rules);
  battle.waiting.push({ side, order });
  return null;
}

/** Standing formations: how a joint move keeps the places of its squads. */
export function applyOrder(
  battle: Pick<FieldBattle, "squads" | "tick">,
  order: Exclude<FieldOrder, { type: "cast" | "skill" }>,
  rules: FieldRules,
): void {
  const squads = order.squads.map((id) => squadOf(battle, id)).filter((s): s is Squad => s !== undefined);
  const lead = squads[0];
  if (!lead) return;
  for (const s of squads) {
    if (s.status === "dead" || s.status === "gone") continue;
    if (order.type === "rally") {
      if (s.status !== "fleeing") continue;
      s.status = "line";
      s.morale = rules.morale.rallied * 100;
      s.order = { kind: "hold" };
      s.post = { x: s.x, y: s.y };
      s.way = [];
      s.wayTo = null;
      continue;
    }
    if (s.status === "fleeing") continue;
    if (order.type === "stance") s.stance = order.stance;
    else if (order.type === "hold") {
      s.order = { kind: "hold" };
      s.post = { x: s.x, y: s.y };
    } else if (order.type === "attack") {
      s.order = { kind: "attack", target: order.target };
      if (zealReady(battle, s)) s.zeal = { blows: rules.command.zeal.blows, again: 0 };
    } else {
      const off = { x: s.x - lead.x, y: s.y - lead.y };
      const path = order.path.map((p) => ({ x: p.x + off.x, y: p.y + off.y }));
      s.order = { kind: order.type === "disengage" ? "retreat" : "move", path };
    }
    if (order.type !== "disengage" && order.condition) s.condition = order.condition;
    s.way = [];
    s.wayTo = null;
  }
}

/** The field as it will be once the orders given since the last tick begin to work: what the player has just said. */
export function afterOrders<T extends Pick<FieldBattle, "squads" | "tick" | "waiting">>(
  battle: T,
  rules: FieldRules,
): T {
  if (battle.waiting.every((w) => w.order.type === "cast" || w.order.type === "skill")) return battle;
  const next = structuredClone(battle);
  for (const { order } of next.waiting)
    if (order.type !== "cast" && order.type !== "skill") applyOrder(next, order, rules);
  return next;
}
