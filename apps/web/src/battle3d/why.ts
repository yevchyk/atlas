import { type FieldSide, type FieldStructure, type FieldView, inLine, type Squad } from "@atlas/battle/field";
import type { FieldRules } from "@atlas/shared";
import { time } from "./time";

/**
 * How many squads a side can still lose before its army leaves the field; 1 is the last warning. The bars of
 * strength do not tell it: an army goes when few squads stand, however whole they are.
 */
export function leftToBreak(view: FieldView, side: FieldSide, rules: Pick<FieldRules, "defeatPercent">): number {
  const standing = view.squads.filter((s) => s.side === side && inLine(s)).length;
  return Math.max(0, standing - Math.floor((view.sides[side].squads * rules.defeatPercent) / 100));
}

const squadsWord = (n: number): string => {
  const [ten, one] = [n % 100, n % 10];
  if (one === 1 && ten !== 11) return "загін";
  return one >= 2 && one <= 4 && (ten < 12 || ten > 14) ? "загони" : "загонів";
};
/** A verb that agrees with a number of squads. */
const agree = (n: number, one: string, few: string, many: string): string =>
  ({ загін: one, загони: few })[squadsWord(n)] ?? many;
const ranWord = (n: number): string => agree(n, "утік", "утекли", "утекло");
const fellWord = (n: number): string => agree(n, "поліг", "полягли", "полягло");
const names = (squads: readonly Squad[]): string =>
  [...new Set(squads.map((s) => s.hero?.name ?? s.name))].slice(0, 2).join(" і ");

/** Why a battle has ended as it has, in words: first what happened, then what to try next time. */
export function whyLost(
  view: FieldView,
  side: FieldSide,
  rules: Pick<FieldRules, "defeatPercent" | "formats">,
  /** The garrison has fought without its owner: only walls and more men would have helped. */
  watching = false,
): [what: string, next: string | null] {
  const own = view.squads.filter((s) => s.side === side);
  const standing = own.filter(inLine);
  const fled = own.filter((s) => s.status === "fleeing" || s.status === "gone");
  const broke = leftToBreak(view, side, rules) === 0;
  // Led away by the player: they know why, there is nothing to teach.
  if (!broke && view.tick < (rules.formats[view.format]?.maxTicks ?? 0)) return ["Ти вивів військо з бою.", null];
  const what = broke
    ? `У строю лишилось ${standing.length} з ${own.length}, тож військо відступило.`
    : "Час вийшов, а сили в них лишилось більше.";
  if (watching) {
    const walls = view.structures.some((t) => t.side === side && (t.kind === "fence" || t.kind === "gate"));
    const next = walls
      ? "Поклади більше загонів до замку й постав вежі: вони б'ють тих, хто застряг під стіною."
      : "Залога билася в чистому полі. Паркан і вежі тримають ворога під стрілами.";
    return [what, next];
  }
  const idle = own.filter((s) => s.kills === 0 && s.hp === s.maxHp && s.status !== "dead");
  const { points, cap } = view.sides[side];
  if (idle.length > 0) {
    return [what, `Не дійшли до бою: ${names(idle)}. Торкнись картки загону й покажи йому ворога.`];
  }
  if (fled.length * 2 >= own.length) {
    const n = fled.length;
    const many = `${n} ${squadsWord(n)} ${ranWord(n)}, а не ${fellWord(n)}`;
    return [
      what,
      `${many}: дух падає від ударів у бік і втечі сусідів. Тримай загони поруч, а тих, хто тікає, збирай героєм.`,
    ];
  }
  if (points * 10 >= cap * 8) {
    return [
      what,
      `Лишилось ${points} невикористаних наказів. Веди загони сам: удар у бік чи в спину б'є значно дужче.`,
    ];
  }
  return [what, "Спробуй зустріти їх разом: два загони проти одного, стрільці позаду, вершники збоку."];
}

const works: Array<
  [name: string, kinds: readonly FieldStructure["kind"][], tell: (n: number, clock: string) => string]
> = [
  ["Стіни", ["fence", "gate"], (_, clock) => `стримували ${clock}`],
  ["Вежі", ["archer-tower"], (n) => `вбили ${n}`],
  ["Гармати", ["cannon"], (n) => `вбили ${n}`],
  ["Рів", ["moat"], (_, clock) => `ворог грузнув ${clock}`],
  ["Пастки", ["trap"], (n) => `забрали ${n}`],
];

/** What each kind of the player's fortifications has done in the battle; `null` stands for "nothing". */
export function fortDid(
  view: Pick<FieldView, "structures">,
  side: FieldSide,
  tickSeconds: number,
): Array<[name: string, did: string | null]> {
  return works.flatMap(([name, kinds, tell]): Array<[string, string | null]> => {
    const own = view.structures.filter((t) => t.side === side && kinds.includes(t.kind));
    if (own.length === 0) return [];
    const work = own.reduce((sum, t) => sum + (t.work ?? 0), 0);
    const felled = Math.round(work / 100);
    const kills = kinds.some((k) => k === "archer-tower" || k === "cannon" || k === "trap");
    return [[name, (kills ? felled : work) > 0 ? tell(felled, time(work * tickSeconds)) : null]];
  });
}

/** Why the field is ours, in one line: how the enemy went, and whose work it was. */
export function whyWon(view: FieldView, side: FieldSide, rules: Pick<FieldRules, "defeatPercent" | "formats">): string {
  const foes = view.squads.filter((s) => s.side !== side);
  const dead = foes.filter((s) => s.status === "dead").length;
  const fled = foes.filter((s) => s.status === "fleeing" || s.status === "gone").length;
  const late = view.tick >= (rules.formats[view.format]?.maxTicks ?? Number.POSITIVE_INFINITY);
  const how =
    late && leftToBreak(view, side === "attacker" ? "defender" : "attacker", rules) > 0
      ? "Військо вистояло до кінця."
      : fled > dead
        ? `Ворог зламався: ${ranWord(fled)} ${fled} ${squadsWord(fled)}.`
        : dead === foes.length
          ? "Ворог поліг до останнього загону."
          : `Ворог не витримав: розбито ${dead} ${squadsWord(dead)}, решта відступила.`;
  const best = bestOf(view, side)[0];
  return best ? `${how} Відзнака бою: ${best.hero?.name ?? best.name}.` : how;
}

/** Those who have fought and still stand, the best of them first; when nobody stands, all who have fought. */
export function bestOf(view: FieldView, side: FieldSide): Squad[] {
  const fought = view.squads.filter((s) => s.side === side && s.kills > 0).sort((a, b) => b.kills - a.kills);
  const stand = fought.filter(inLine);
  return stand.length > 0 ? stand : fought;
}
