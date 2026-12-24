import type { FieldGrid } from "./grid";
import { distance, div, type Point } from "./math";
import { inLine, orderCost, orderProblem, spellCost } from "./orders";
import type { FieldBattle, FieldContext, FieldOrder, FieldSide, Squad } from "./types";

/**
 * A commander for armies without a player: lairs, monsters, castles whose owner is away. It pays the same
 * command points as people do and sees only what is on the field. Answers with one order, or none.
 */
export function commandSide(
  battle: FieldBattle,
  side: FieldSide,
  grid: FieldGrid,
  context: FieldContext,
): FieldOrder | null {
  void grid;
  const { rules, troops } = context;
  const own = battle.sides[side];
  const mine = battle.squads.filter((s) => s.side === side);
  const line = mine.filter(inLine);
  const foes = battle.squads.filter((s) => s.side !== side && inLine(s));
  if (battle.phase !== "fight" || line.length === 0 || foes.length === 0) return null;
  const allowed = (order: FieldOrder) => (orderProblem(battle, side, order, context) === null ? order : null);
  const hero = line.find((s) => s.hero);

  // Bring back those who run past the hero.
  for (const s of mine) {
    if (s.status !== "fleeing" || s.hp * 4 < s.maxHp) continue;
    const order = allowed({ type: "rally", squads: [s.id] });
    if (order) return order;
  }

  if (hero && own.points >= 1) {
    const burn = rules.spells["fire-rain"];
    if (burn && own.mana >= spellCost(battle, side, "fire-rain", rules)) {
      // Fire where enemies crowd and friends do not stand.
      let best: Point | null = null;
      let most = 1;
      for (const f of foes) {
        if (distance(f, hero) > rules.mana.reach) continue;
        const crowd = foes.filter((e) => distance(e, f) <= burn.size).length;
        const friends = line.filter((e) => distance(e, f) <= burn.size + 600).length;
        if (crowd - friends * 2 > most) {
          most = crowd - friends * 2;
          best = { x: f.x, y: f.y };
        }
      }
      const order = best && allowed({ type: "cast", spell: "fire-rain", at: best });
      if (order) return order;
    }
    const weak = line
      .filter((s) => s.fighting && s.hp * 100 < s.maxHp * 60 && s.effects.length === 0)
      .sort((a, b) => b.maxHp - a.maxHp || (a.id < b.id ? -1 : 1))[0];
    if (weak) {
      const order =
        allowed({ type: "cast", spell: "regrowth", squad: weak.id }) ??
        allowed({ type: "cast", spell: "stone-skin", squad: weak.id });
      if (order) return order;
    }
    // A battle cry when most of those who hear it are already at it.
    const cry = rules.spells["rally-call"];
    if (cry) {
      const near = line.filter((s) => distance(s, hero) <= cry.size);
      const busy = near.filter((s) => s.fighting || s.shooting);
      if (busy.length >= 3 && busy.length * 2 > near.length && near.every((s) => s.effects.length === 0)) {
        const order = allowed({ type: "cast", spell: "rally-call" });
        if (order) return order;
      }
    }
    // Fog over the shooters who hit from afar, while the own ones are fewer.
    const archers = foes.filter((s) => s.shooting && distance(s, hero) <= rules.mana.reach);
    const bows = line.filter((s) => s.shooting).length;
    const thick = archers[0];
    if (thick && archers.length >= 2 && bows < archers.length && !battle.zones.some((z) => z.kind === "fog")) {
      const order = allowed({ type: "cast", spell: "fog", at: { x: thick.x, y: thick.y } });
      if (order) return order;
    }
  }

  // Behind walls the army keeps its place: a sally costs more than it brings.
  if (battle.siege && side === "defender") return null;
  // Keep a reserve: points are worth more when something goes wrong.
  if (own.points < 4) return null;
  const quick = (s: Squad) => {
    const t = troops[s.troop];
    return t?.class === "cavalry" || t?.class === "flyer" || t?.attack === "assassin";
  };
  const soft = (s: Squad) => troops[s.troop]?.class === "ranged" || troops[s.troop]?.class === "support";
  // Riders go for archers nobody guards, or for the back of a squad that is already busy.
  for (const s of line) {
    if (!quick(s) || s.fighting || s.order.kind !== "none") continue;
    const prey = foes
      .filter((e) => soft(e) || e.fighting)
      .map((e) => ({ e, score: distance(s, e) - (soft(e) ? 3000 : 0) - (e.fighting ? 2500 : 0) }))
      .sort((a, b) => a.score - b.score || (a.e.id < b.e.id ? -1 : 1))[0]?.e;
    if (!prey || distance(s, prey) > 16000) continue;
    const order = allowed({ type: "attack", squads: [s.id], target: prey.id });
    if (order) return order;
  }
  // Shooters gather their fire on one squad.
  const shooters = line.filter((s) => troops[s.troop]?.class === "ranged" && !s.fighting && s.order.kind === "none");
  const lead = shooters[0];
  if (lead && own.points >= 6) {
    const group = shooters
      .filter((s) => distance(s, lead) <= rules.command.groupReach)
      .slice(0, rules.command.groupMax);
    const target = foes
      .filter((e) => distance(e, lead) < rules.range.bow)
      .sort((a, b) => div(a.hp * 100, a.maxHp) - div(b.hp * 100, b.maxHp) || (a.id < b.id ? -1 : 1))[0];
    if (target && group.length > 1) {
      const order: FieldOrder = { type: "attack", squads: group.map((s) => s.id), target: target.id };
      if (own.points - orderCost(order, rules) >= 2) return allowed(order);
    }
  }
  return null;
}
