import { isSoft } from "@atlas/shared";
import { type FieldGrid, nearestFree, solid } from "./grid";
import { distance, div, type Point, towards } from "./math";
import { inLine, orderCost, orderProblem, spellCost, zealReady } from "./orders";
import { skillMoment, skillOf } from "./skills";
import type { FieldBattle, FieldContext, FieldOrder, FieldSide, Squad } from "./types";

/** A hero whose squad is down to this share of itself is worth more alive than in the front row. */
const HERO_WORN = 60;
/** How far a worn squad steps back. */
const STEP_BACK = 7000;
/** A squad with nobody in front of it helps a friend this near. */
const HELP_REACH = 9000;

const nearest = (s: Squad, foes: readonly Squad[]): Squad =>
  foes.reduce((a, b) =>
    distance(s, b) < distance(s, a) || (distance(s, b) === distance(s, a) && b.id < a.id) ? b : a,
  );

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
  const { rules, troops } = context;
  const own = battle.sides[side];
  const mine = battle.squads.filter((s) => s.side === side);
  const line = mine.filter(inLine);
  const foes = battle.squads.filter((s) => s.side !== side && inLine(s));
  if (battle.phase !== "fight" || line.length === 0 || foes.length === 0) return null;
  const allowed = (order: FieldOrder) => (orderProblem(battle, side, order, context) === null ? order : null);
  const hero = line.find((s) => s.hero);
  const soft = (s: Squad) => {
    const troop = troops[s.troop];
    return troop !== undefined && isSoft(troop);
  };

  // Bring back those who run past the hero.
  for (const s of mine) {
    if (s.status !== "fleeing" || s.hp * 4 < s.maxHp) continue;
    const order = allowed({ type: "rally", squads: [s.id] });
    if (order) return order;
  }

  // The hero leaves the front row before the squad around them is gone, and stays behind it.
  if (hero && line.length > 1 && hero.hp * 100 < hero.maxHp * HERO_WORN) {
    if (hero.fighting) {
      const back = behind(hero, line, foes, grid);
      const order = back && allowed({ type: "disengage", squads: [hero.id], path: [back] });
      if (order) return order;
    }
    // Whoever runs after them meets the nearest squad with free hands.
    const hunter = foes
      .filter((e) => distance(e, hero) <= 3000)
      .sort((a, b) => distance(a, hero) - distance(b, hero) || (a.id < b.id ? -1 : 1))[0];
    const guard =
      hunter &&
      line
        .filter((s) => !s.hero && !s.fighting && !soft(s) && distance(s, hunter) <= HELP_REACH)
        .sort((a, b) => distance(a, hunter) - distance(b, hunter) || (a.id < b.id ? -1 : 1))[0];
    if (guard && !(guard.order.kind === "attack" && guard.order.target === hunter.id)) {
      const order = allowed({ type: "attack", squads: [guard.id], target: hunter.id });
      if (order) return order;
    }
    if (!hero.fighting && (hero.order.kind === "none" || hero.order.kind === "attack")) {
      const order = allowed({ type: "hold", squads: [hero.id] });
      if (order) return order;
    }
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

  // What somebody can do once in a while, at the moment it is made for: the strongest first. One point stays for a
  // squad that has to be brought back.
  if (own.points >= rules.command.costs.skill + 1) {
    const able = line
      .filter((s) => {
        const skill = skillOf(troops[s.troop], rules);
        return skill !== null && skillMoment(battle, s, skill, context);
      })
      .sort((a, b) => b.hp - a.hp || (a.id < b.id ? -1 : 1));
    for (const s of able) {
      const order = allowed({ type: "skill", squads: [s.id] });
      if (order) return order;
    }
  }

  // Behind walls the army keeps its place: a sally costs more than it brings.
  if (battle.siege && side === "defender") return null;
  // Two careful armies would look at each other until the evening: with nothing left to save up, this one goes first.
  const idle = (s: Squad) => !s.fighting && !s.shooting && !s.moving && s.order.kind === "none";
  if (own.points >= own.cap && line.every(idle) && foes.every((s) => !s.fighting && !s.shooting && !s.moving)) {
    const pairs = line
      .filter((s) => !soft(s) && !s.hero)
      .map((s) => ({ s, foe: nearest(s, foes) }))
      .sort((a, b) => distance(a.s, a.foe) - distance(b.s, b.foe) || (a.s.id < b.s.id ? -1 : 1));
    const first = pairs[0];
    if (first) {
      const group = [first.s, ...pairs.slice(1).map((p) => p.s)]
        .filter((s) => distance(s, first.s) <= rules.command.groupReach)
        .slice(0, rules.command.groupMax);
      const order = allowed({ type: "attack", squads: group.map((s) => s.id), target: first.foe.id });
      if (order) return order;
    }
  }
  // Keep a reserve: points are worth more when something goes wrong.
  if (own.points < 4) return null;
  // A word to the hero's own squad in a fight: it strikes harder. To light the others takes a player.
  if (hero?.fighting && zealReady(battle, hero)) {
    const order = allowed({ type: "attack", squads: [hero.id], target: hero.fighting });
    if (order) return order;
  }
  const quick = (s: Squad) => {
    const t = troops[s.troop];
    return t?.class === "cavalry" || t?.class === "flyer" || t?.attack === "assassin";
  };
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
  // Points that would only lie there: a squad without an enemy of its own strikes one a friend already holds.
  if (own.points * 10 >= own.cap * 6) {
    for (const s of line) {
      if (s.fighting || s.order.kind !== "none" || soft(s) || s.hero) continue;
      const near = foes.reduce((least, e) => Math.min(least, distance(s, e)), Number.MAX_SAFE_INTEGER);
      const held = foes
        .filter((e) => e.fighting && distance(s, e) <= Math.min(HELP_REACH, near + 2500))
        .sort((a, b) => a.hp - b.hp || (a.id < b.id ? -1 : 1))[0];
      const order = held && allowed({ type: "attack", squads: [s.id], target: held.id });
      if (order) return order;
    }
  }
  return null;
}

/** A free place behind the own line: away from the enemies who press on the squad. */
function behind(s: Squad, line: readonly Squad[], foes: readonly Squad[], grid: FieldGrid): Point | null {
  const press = foes.filter((e) => distance(s, e) <= 4000);
  const from = press.length > 0 ? press : foes;
  const heart = {
    x: div(
      from.reduce((sum, e) => sum + e.x, 0),
      from.length,
    ),
    y: div(
      from.reduce((sum, e) => sum + e.y, 0),
      from.length,
    ),
  };
  const gap = distance(heart, s);
  const friend = line
    .filter((f) => f.id !== s.id && distance(f, heart) > gap)
    .sort((a, b) => distance(a, s) - distance(b, s) || (a.id < b.id ? -1 : 1))[0];
  const away = gap > 0 ? towards(s, { x: s.x * 2 - heart.x, y: s.y * 2 - heart.y }, STEP_BACK) : null;
  const goal = away ?? friend;
  return goal ? nearestFree(grid, { x: goal.x, y: goal.y }, (cell) => !solid(grid, cell)) : null;
}
