import type { FieldSide, FieldView } from "@atlas/battle/field";
import { useEffect, useRef, useState } from "react";
import { type Chance, chancesOf } from "./chance";
import type { Roster } from "./data";
import { spellSkill, zealSkill } from "./learned";
import { REST_MS, type Slot, turnSlot } from "./moment";

/** Nothing is offered in the first moments of a battle. */
const START_MS = 5_000;
/** The button goes away slowly: a finger on its way to it must not land on the field behind. */
const LEAVE_MS = 700;

/** "Now!": a good moment that one touch takes. It comes rarely and does not wait long. */
export function Now(p: {
  view: FieldView;
  side: FieldSide;
  context: Roster["context"];
  onTake: (chance: Chance) => void;
  /** While it waits for a finger the battle must not run away. */
  onWait: (waits: boolean) => void;
}) {
  const { view, side, context } = p;
  const [slot, setSlot] = useState<Slot>(() => ({ chance: null, came: 0, rests: Date.now() + START_MS }));
  const [gone, setGone] = useState<{ chance: Chance; taken: boolean } | null>(null);
  const wait = useRef(p.onWait);
  wait.current = p.onWait;

  useEffect(() => {
    const [zeal, alone] = [!zealSkill.known(), spellSkill.known()];
    setSlot((old) => turnSlot(old, (soft) => chancesOf(view, side, context, { soft, zeal, alone }), Date.now()));
  }, [view, side, context]);

  const { chance } = slot;
  const last = useRef<Chance | null>(null);
  const taken = useRef(false);
  const waits = chance !== null;
  if (chance) last.current = chance;
  useEffect(() => {
    if (!waits) return;
    taken.current = false;
    wait.current(true);
    return () => {
      wait.current(false);
      if (last.current) setGone({ chance: last.current, taken: taken.current });
    };
  }, [waits]);
  useEffect(() => {
    if (!gone) return;
    const t = setTimeout(() => setGone(null), LEAVE_MS);
    return () => clearTimeout(t);
  }, [gone]);

  if (chance)
    return (
      <button
        type="button"
        className="fb-now"
        onClick={() => {
          taken.current = true;
          setSlot({ chance: null, came: 0, rests: Date.now() + REST_MS });
          p.onTake(chance);
        }}
      >
        <b>Зараз!</b> {chance.text}
      </button>
    );
  return gone ? (
    <span className={`fb-now leaves ${gone.taken ? "taken" : ""}`} aria-hidden>
      <b>Зараз!</b> {gone.chance.text}
    </span>
  ) : null;
}
