import type { FieldSide, FieldView } from "@atlas/battle/field";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { type Chance, chancesOf } from "./chance";
import type { Roster } from "./data";
import { callSkill, spellSkill, zealSkill } from "./learned";
import { EAGER_MS, REST_MS, type Slot, turnSlot, WAIT_MS } from "./moment";
import "./now.css";

/** Nothing is offered in the first moments of a battle. */
const START_MS = 5_000;
/**
 * The button goes away slowly: a finger on its way to it must not land on the field behind, and what it offered is
 * done if it can still be done well.
 */
const LEAVE_MS = 1_000;

/** A squad calls: a good moment that one touch takes. It does not wait long. */
export function Now(p: {
  view: FieldView;
  side: FieldSide;
  roster: Roster;
  onTake: (chance: Chance) => void;
  /** The finger came when there was nothing to take any more. */
  onLate: () => void;
  /** Who calls now: the battle must not run away from the finger, and the eye goes to them. */
  onCall: (chance: Chance | null) => void;
  /** Whether a squad is on the screen. */
  seen: (id: string) => boolean;
}) {
  const { view, side, roster } = p;
  const { context } = roster;
  const [slot, setSlot] = useState<Slot>(() => ({ chance: null, came: 0, rests: Date.now() + START_MS }));
  const [gone, setGone] = useState<{ chance: Chance; taken: boolean } | null>(null);
  const call = useRef(p.onCall);
  call.current = p.onCall;
  const sight = useRef(p.seen);
  sight.current = p.seen;

  useEffect(() => {
    const [zeal, alone] = [!zealSkill.known(), spellSkill.known()];
    const rest = callSkill.known() ? REST_MS : EAGER_MS;
    const seen = (id: string) => sight.current(id);
    setSlot((old) =>
      turnSlot(old, (soft) => chancesOf(view, side, context, { soft, zeal, alone, seen }), Date.now(), rest),
    );
  }, [view, side, context]);

  const { chance } = slot;
  const last = useRef<Chance | null>(null);
  const taken = useRef(false);
  const key = chance?.key;
  if (chance) last.current = chance;
  // One call from its first moment to its last.
  useEffect(() => {
    if (!key) return;
    taken.current = false;
    call.current(last.current);
    return () => {
      call.current(null);
      if (last.current) setGone({ chance: last.current, taken: taken.current });
    };
  }, [key]);
  useEffect(() => {
    if (!gone) return;
    const t = setTimeout(() => setGone(null), LEAVE_MS);
    return () => clearTimeout(t);
  }, [gone]);

  const said = chance ?? gone?.chance;
  const caller = said && view.squads.find((s) => s.id === said.by);
  const face = caller && (roster.portraits[caller.hero?.model ?? caller.troop] ?? roster.portraits[caller.troop]);
  const words = said && (
    <>
      {face && <img src={face} alt="" />}
      <small>{said.who}</small>
      <b>{said.text}</b>
    </>
  );
  if (chance)
    return (
      <button
        key={chance.key}
        type="button"
        className="fb-now"
        style={{ "--waits": `${WAIT_MS}ms` } as CSSProperties}
        onClick={() => {
          taken.current = true;
          callSkill.learn();
          setSlot({ chance: null, came: 0, rests: Date.now() + (callSkill.known() ? REST_MS : EAGER_MS) });
          p.onTake(chance);
        }}
      >
        {words}
      </button>
    );
  if (!gone) return null;
  const late = () => {
    if (gone.taken) return;
    const { key: old } = gone.chance;
    const still = chancesOf(view, side, context, { soft: true, zeal: true }).find((c) => c.key === old);
    setGone({ ...gone, taken: true });
    if (!still) return p.onLate();
    callSkill.learn();
    p.onTake(still);
  };
  return (
    <button
      type="button"
      className={`fb-now leaves ${gone.taken ? "taken" : ""}`}
      aria-hidden
      tabIndex={-1}
      onClick={late}
    >
      {words}
    </button>
  );
}
