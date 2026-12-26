import type { FieldContext, FieldSide, FieldView, Squad } from "@atlas/battle/field";
import type { TroopClassId } from "@atlas/shared";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { Roster } from "./data";
import { leadSkill } from "./learned";
import { Teacher } from "./school/Teacher";

/** The captain speaks when it is seen who comes and who waits, and does not wait for an answer longer than that; ticks. */
const LOOKS = 2;
const WAITS = 12;
/** Who can speak at all: dogs and boars give no advice. */
const PEOPLE = new Set<TroopClassId | undefined>(["infantry", "spears", "ranged", "cavalry", "support", "artillery"]);

/** Whose words these are: the hero's, without one those of the strongest squad of people. */
export function speakerOf(view: FieldView, side: FieldSide, { troops }: Pick<FieldContext, "troops">): Squad | null {
  const line = view.squads.filter((s) => s.side === side && s.status === "line");
  return (
    line.find((s) => s.hero) ??
    line.filter((s) => PEOPLE.has(troops[s.troop]?.class)).sort((a, b) => b.hp - a.hp || (a.id < b.id ? -1 : 1))[0] ??
    null
  );
}

/**
 * What the captain says before the armies meet: in each of the first few battles something else. Null when there is
 * nothing true to say: nobody but a hero can light a squad.
 * @param comes whether the enemy has been seen to move
 */
export function counsel(
  view: FieldView,
  side: FieldSide,
  context: FieldContext,
  { led, comes }: { led: number; comes: boolean },
): string | null {
  const line = view.squads.filter((s) => s.status === "line");
  if (led === 0)
    return comes
      ? "Ідуть на нас. Стоїмо, хай ловлять стріли? Чи гукнеш усіх уперед? Кажи, ми чекаємо."
      : "Стоять і чекають. Доведеться йти нам. Торкнись загону й покажи, кого бити, або гукни всіх.";
  if (led === 1)
    return line.some((s) => s.side === side && context.troops[s.troop]?.class === "cavalry")
      ? "Кіннота б'є найдужче збоку. Притримай її, доки піхота не зчепиться."
      : "Двоє на одного то найкращий бій. Кидай вільних туди, де вже б'ються.";
  if (!line.some((s) => s.side === side && s.hero)) return null;
  return `Твоє слово запалює загін: удар на ${context.rules.command.zeal.percent}% дужчий, та ненадовго. Кажи вчасно.`;
}

/** The captain's words while they stand on the screen: till the first order, the first blow, or for a while. */
export function useCouncil(
  view: FieldView,
  side: FieldSide,
  context: FieldContext,
  /** The player leads a battle of their own, not a lesson. */
  on: boolean,
): { say: string | null; close: () => void } {
  const [say, setSay] = useState<string | null>(null);
  const done = useRef(false);
  const comes = useRef(false);
  const close = useCallback(() => {
    if (done.current) return;
    done.current = true;
    leadSkill.learn();
    setSay(null);
  }, []);
  useEffect(() => {
    if (!on || done.current) return;
    const met = view.squads.some((s) => s.fighting || s.shooting);
    if (view.squads.some((s) => s.side !== side && s.moving)) comes.current = true;
    if (say !== null && (met || view.tick > WAITS || view.waiting.length > 0 || view.sides[side].spent > 0)) close();
    else if (say === null && (leadSkill.known() || view.tick > LOOKS + 1 || met)) done.current = true;
    else if (view.tick >= LOOKS) {
      const words = counsel(view, side, context, { led: leadSkill.count(), comes: comes.current });
      if (words === null) done.current = true;
      setSay(words);
    }
  }, [view, side, context, on, say, close]);
  return { say, close };
}

export function Council(p: {
  box: RefObject<HTMLElement | null>;
  view: FieldView;
  side: FieldSide;
  roster: Roster;
  say: string;
  onClose: () => void;
}) {
  // The same face from the first word to the last, whoever is stronger by then.
  const [who] = useState(() => speakerOf(p.view, p.side, p.roster.context));
  const face = who && (p.roster.portraits[who.hero?.model ?? who.troop] ?? p.roster.portraits[who.troop]);
  return (
    <Teacher
      box={p.box}
      name={who?.hero?.name ?? who?.name ?? "Дозорець"}
      face={face ?? undefined}
      id="council"
      say={p.say}
      out="Гаразд"
      onOut={p.onClose}
    />
  );
}
