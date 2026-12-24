import { type FieldSide, type FieldView, inLine, type Squad } from "@atlas/battle/field";
import type { FieldRules } from "@atlas/shared";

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
const ranWord = (n: number): string => ({ загін: "утік", загони: "утекли" })[squadsWord(n)] ?? "утекло";
const names = (squads: readonly Squad[]): string =>
  [...new Set(squads.map((s) => s.hero?.name ?? s.name))].slice(0, 2).join(" і ");

/** Why a battle has ended as it has, in words: first what happened, then what to try next time. */
export function whyLost(
  view: FieldView,
  side: FieldSide,
  rules: Pick<FieldRules, "defeatPercent" | "formats">,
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
  const idle = own.filter((s) => s.kills === 0 && s.hp === s.maxHp && s.status !== "dead");
  const { points, cap } = view.sides[side];
  if (idle.length > 0) {
    return [what, `${names(idle)} так і не вступили в бій. Торкнись картки загону й покажи йому ворога.`];
  }
  if (fled.length * 2 >= own.length) {
    const many = `${fled.length} ${squadsWord(fled.length)} утекли, а не полягли`;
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
        : `Ворог поліг: розбито ${dead} ${squadsWord(dead)} з ${foes.length}.`;
  const best = view.squads.filter((s) => s.side === side && s.kills > 0).sort((a, b) => b.kills - a.kills)[0];
  return best ? `${how} Відзнака бою: ${best.hero?.name ?? best.name}.` : how;
}
