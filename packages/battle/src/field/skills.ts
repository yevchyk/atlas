import { type FieldRules, type Skill, type SkillEffect, shootsAfar, type Troop } from "@atlas/shared";
import { distance } from "./math";
import type { FieldContext, OpenBattle, Squad } from "./types";

/** Skills of squads: what a creature can do once in a while when it is told to. The numbers live in the rules. */

const inLine = (s: Squad) => s.status === "line";
const onField = (s: Squad) => s.status === "line" || s.status === "fleeing";

export const effectOf = (s: Squad, kind: Squad["effects"][number]["kind"]) => s.effects.find((e) => e.kind === kind);
/** Percent of an effect on a squad now, 0 for none. */
export const effectPower = (s: Squad, kind: SkillEffect): number => effectOf(s, kind)?.power ?? 0;

export const skillOf = (troop: Troop | undefined, rules: FieldRules): Skill | null =>
  troop?.skill === undefined ? null : (rules.skills[troop.skill] ?? null);

/** Ticks until a squad can use its skill again; 0 when it can now. */
export const skillRests = (battle: Pick<OpenBattle, "tick">, s: Squad): number =>
  Math.max(0, (s.skillAt ?? 0) - battle.tick);

/** The enemy a skill goes at when nobody is named: the one it fights, shoots at or runs for. */
const inFront = (battle: Pick<OpenBattle, "squads">, s: Squad): Squad | null => {
  const id = s.fighting ?? s.shooting ?? s.chasing ?? (s.order.kind === "attack" ? s.order.target : null);
  return battle.squads.find((e) => e.id === id && onField(e)) ?? null;
};

/** Everybody who would feel it now: the one in front, or all the enemies within its reach. */
export function skillFoes(
  battle: Pick<OpenBattle, "squads">,
  s: Squad,
  skill: Skill,
  target?: string,
): { foe: Squad | null; foes: Squad[] } {
  const foe = (target && battle.squads.find((e) => e.id === target && e.side !== s.side && onField(e))) || null;
  const front = foe ?? inFront(battle, s);
  if (!skill.foes && !skill.blow && !skill.fright) return { foe: null, foes: [] };
  if (skill.reach === 0) return { foe: front, foes: front ? [front] : [] };
  return {
    foe: front,
    foes: battle.squads.filter((e) => e.side !== s.side && onField(e) && distance(e, s) <= skill.reach),
  };
}

/** Whether there is anybody for it: a blow into the air is a waste, and a sword does not reach over a street. */
export function skillAims(
  battle: OpenBattle,
  s: Squad,
  skill: Skill,
  { troops, rules }: FieldContext,
  target?: string,
): boolean {
  if (!skill.foes && !skill.blow && !skill.fright) return true;
  const { foe, foes } = skillFoes(battle, s, skill, target);
  if (skill.reach > 0) return foes.length > 0;
  if (!foe) return false;
  if (s.fighting === foe.id || s.shooting === foe.id) return true;
  const troop = troops[s.troop];
  return troop !== undefined && shootsAfar(troop) && distance(s, foe) <= (troop.shot?.range ?? rules.range.magic);
}

/** Uses the skill of a squad now. Null when it cannot: it has fled since the order, or nobody is there any more. */
export function useSkill(
  battle: OpenBattle,
  id: string,
  target: string | undefined,
  context: FieldContext,
): { squad: Squad; skill: Skill; foe: Squad | null; foes: Squad[] } | null {
  const squad = battle.squads.find((s) => s.id === id);
  if (!squad || !inLine(squad) || skillRests(battle, squad) > 0) return null;
  const skill = skillOf(context.troops[squad.troop], context.rules);
  if (!skill || !skillAims(battle, squad, skill, context, target)) return null;
  const { foe, foes } = skillFoes(battle, squad, skill, target);
  squad.skillAt = battle.tick + skill.ticks + skill.rest;
  const until = battle.tick + skill.ticks - 1;
  const add = (s: Squad, given: Partial<Record<SkillEffect, number>> | undefined) => {
    for (const [kind, power] of Object.entries(given ?? {}) as Array<[SkillEffect, number]>) {
      const old = effectOf(s, kind);
      // Two of a kind do not add up: the stronger one stays.
      if (old && old.power > power && old.until >= battle.tick) continue;
      s.effects = [...s.effects.filter((e) => e !== old), { kind, until, power }];
    }
  };
  add(squad, skill.own);
  if (skill.friends)
    for (const s of battle.squads)
      if (s.side === squad.side && inLine(s) && distance(s, squad) <= skill.reach) add(s, skill.friends);
  for (const s of foes) add(s, skill.foes);
  return { squad, skill, foe, foes };
}

/** Whether now is the moment the skill was made for. */
export function skillMoment(battle: OpenBattle, s: Squad, skill: Skill, context: FieldContext): boolean {
  if (!inLine(s) || skillRests(battle, s) > 0 || !skillAims(battle, s, skill, context)) return false;
  switch (skill.when) {
    case "fight":
      return s.fighting !== null;
    case "shoot":
      return s.shooting !== null && s.fighting === null;
    case "shot-at":
      return battle.squads.some((e) => e.side !== s.side && e.shooting === s.id);
    case "hurt":
      return s.hp * 100 < s.maxHp * 70 && (s.fighting !== null || s.shooting !== null);
    case "run": {
      const foe = inFront(battle, s);
      return !s.fighting && foe !== null && distance(s, foe) <= 6000 && distance(s, foe) > 1500;
    }
  }
}
