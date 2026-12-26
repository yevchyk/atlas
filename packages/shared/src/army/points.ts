import type { Skill, SkillEffect, Troop } from "../content/field";
import { shootsAfar } from "../content/field";
import type { PointRules } from "../content/points";

/**
 * What a fighter costs in points. Everything costs: life, blow, defence, pace, every trait and the skill. Life and
 * blow are multiplied, not added, so a point of blow is dearer on somebody who lives long, and a trait is dearer on
 * somebody who is strong already. How the numbers were found: docs/troop-points.md.
 */

/** What the rules of a battle do with a blow; `FieldRules["damage"]` fits. */
export interface BlowRules {
  bonusPerPoint: number;
  maxMultiplier: number;
  penaltyPerPoint: number;
  minMultiplier: number;
  /** So many fight at once; the rest stand behind them. */
  frontRanks: number;
}

/** What is needed to price somebody: the name, the figure and the tale cost nothing. */
export type Fighter = Pick<
  Troop,
  "count" | "hp" | "power" | "defense" | "speed" | "attack" | "traits" | "shot" | "skill" | "lone"
>;

export interface PointsBook {
  points: PointRules;
  damage: BlowRules;
  skills: Record<string, Skill>;
}

/** One line of the bill: what makes the price higher or lower, and by how much. 108 is 8% more. */
export interface PointsLine {
  /** A stat, `attack`, `guns`, `skill`, or the id of a trait. */
  id: string;
  percent: number;
}

export interface PointsBill {
  /** Of the whole squad. */
  points: number;
  /** Life of the whole squad, and what it strikes in one tick at somebody with a usual defence. */
  life: number;
  blow: number;
  lines: PointsLine[];
}

/** How many of `count` strike on average while they fall one by one and only `front` of them reach the enemy. */
function striking(count: number, front: number): number {
  const wide = Math.min(count, front);
  return (wide * (wide + 1)) / 2 / count + (front * (count - wide)) / count;
}

/** What `power` does to somebody with `defense`: the same rule as in the battle. */
function against(power: number, defense: number, d: BlowRules): number {
  const gap = power - defense;
  return gap >= 0
    ? Math.min(d.maxMultiplier, 100 + gap * d.bonusPerPoint)
    : Math.max(d.minMultiplier, 100 + gap * d.penaltyPerPoint);
}

/** The price of a skill, percent of the price without it: how much it gives, and for how much of the time. */
export function skillPercent(skill: Skill, { skills: r }: PointRules): number {
  const round = skill.ticks + skill.rest;
  const lasting = (given: Partial<Record<SkillEffect, number>> | undefined) =>
    Object.entries(given ?? {}).reduce((sum, [kind, power]) => sum + (power * r.effects[kind as SkillEffect]) / 100, 0);
  const many = skill.reach > 0 ? r.foes / 100 : 1;
  const always =
    (lasting(skill.own) + (lasting(skill.friends) * r.friends) / 100 + lasting(skill.foes) * many) * skill.ticks;
  const once = (skill.blow ?? 0) * many + ((skill.mend ?? 0) * r.mend) / 100 + ((skill.fright ?? 0) * r.fright) / 100;
  // Half: a blow twice as strong makes a squad stronger by the square root of two, not twice.
  return 100 + (always + once) / round / 2;
}

/** The whole bill of a squad. */
export function billOf(who: Fighter, { points: r, damage, skills }: PointsBook): PointsBill {
  const life = who.count * who.hp;
  const front = shootsAfar(who) || who.traits.includes("sweep") ? who.count : damage.frontRanks;
  const blow =
    (striking(who.count, front) * who.power * against(who.power, r.plain.defense, damage)) /
    100 /
    (who.shot?.every ?? 1);
  const together = r.together / 100;
  const lines: PointsLine[] = [
    { id: "life", percent: 100 * (life / r.plain.life) ** together },
    { id: "blow", percent: 100 * (blow / r.plain.blow) ** together },
    { id: "defense", percent: 100 + (who.defense - r.plain.defense) * r.defense },
    // The rules add two metres to everybody's pace, so nobody stands still for nothing.
    { id: "pace", percent: 100 * ((who.speed + 2) / (r.plain.pace + 2)) ** (r.pace / 100) },
    { id: "attack", percent: r.attacks[who.attack] },
  ];
  for (const trait of who.traits) {
    const aimed = shootsAfar(who) && trait.startsWith("anti-") ? r.aimed / 100 : 1;
    lines.push({ id: trait, percent: r.traits[trait] * aimed });
  }
  if (who.shot) {
    const { shot } = who;
    let percent = r.guns.base;
    if (shot.radius > 0) percent = (percent * r.guns.area) / 100;
    if (shot.high) percent = (percent * r.guns.high) / 100;
    lines.push({ id: "guns", percent: percent + (shot.walls * r.guns.walls) / 100 });
  }
  const skill = who.skill === undefined ? undefined : skills[who.skill];
  if (skill) lines.push({ id: "skill", percent: skillPercent(skill, r) });
  const points = lines.reduce((sum, l) => (sum * l.percent) / 100, r.plain.points);
  return { points: Math.max(1, Math.round(points)), life, blow: Math.round(blow), lines };
}

export const pointsOf = (who: Fighter, book: PointsBook): number => billOf(who, book).points;

/** What a full squad of such fighters should cost. */
export const fairPrice = (who: Pick<Fighter, "lone">, rules: PointRules): number =>
  who.lone ? rules.lone : rules.full;

/** How many of them make a full squad: few of the strong, many of the weak. Never more than `most`. */
export function fullSquad(who: Fighter, book: PointsBook, most = 80): number {
  if (who.lone) return 1;
  const price = (count: number) => pointsOf({ ...who, count }, book);
  const fair = fairPrice(who, book.points);
  let count = 1;
  while (count < most && price(count + 1) <= fair) count++;
  // The nearer of the two: one more may be closer to the price than one less.
  return count < most && price(count + 1) - fair < fair - price(count) ? count + 1 : count;
}

/** How many of them `points` buy: what a building gives in a week, or who joins on the map. At least one. */
export const headsFor = (troop: Pick<Troop, "count" | "points">, points: number): number =>
  Math.max(1, Math.round((points * troop.count) / troop.points));
