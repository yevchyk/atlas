import type { FieldContext, FieldSide, FieldView } from "@atlas/battle/field";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { Roster } from "./data";
import { leadSkill } from "./learned";
import "./school/school.css";
import "./now.css";

/** The captain speaks when it is seen who comes and who waits, and does not wait for an answer longer than that; ticks. */
const LOOKS = 2;
const WAITS = 12;

/**
 * What the captain says before the armies meet: in each of the first few battles something else.
 * @param comes whether the enemy has been seen to move
 */
export function counsel(
  view: FieldView,
  side: FieldSide,
  context: FieldContext,
  { led, comes }: { led: number; comes: boolean },
): string {
  const line = view.squads.filter((s) => s.status === "line");
  if (led === 0)
    return comes
      ? "Ідуть на нас. Стоїмо, хай ловлять стріли? Чи гукнеш усіх уперед? Кажи, ми чекаємо."
      : "Стоять і чекають. Доведеться йти нам. Торкнись загону й покажи, кого бити, або гукни всіх.";
  if (led === 1)
    return line.some((s) => s.side === side && context.troops[s.troop]?.class === "cavalry")
      ? "Кіннота б'є найдужче збоку. Притримай її, доки піхота не зчепиться."
      : "Двоє на одного то найкращий бій. Кидай вільних туди, де вже б'ються.";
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
    else if (view.tick >= LOOKS) setSay(counsel(view, side, context, { led: leadSkill.count(), comes: comes.current }));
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
  const hero = p.view.squads.find((s) => s.side === p.side && s.hero);
  const face = hero && (p.roster.portraits[hero.hero?.model ?? hero.troop] ?? p.roster.portraits[hero.troop]);
  return (
    <aside ref={p.box} className="fb-teacher fb-council" aria-live="polite">
      {face && <img src={face} alt="" />}
      <div>
        <b>{hero?.hero?.name ?? "Дозорець"}</b>
        <p>{p.say}</p>
        <footer>
          <span />
          <button type="button" onClick={p.onClose}>
            Гаразд
          </button>
        </footer>
      </div>
    </aside>
  );
}
