import { type FieldSide, type FieldView, otherSide, strengthLeft } from "@atlas/battle/field";
import { type RefObject, useEffect, useState } from "react";
import { SoundSwitch } from "../sound/SoundSwitch";
import type { FieldGame } from "./game";
import { Icon } from "./icons";
import { Strength } from "./Scale";
import { time } from "./time";

/**
 * Over the field stands only what is read at a glance: both strengths, the hour, and one button. The rest of the
 * tools come out while the battle stands still.
 */
export function Top(p: {
  box: RefObject<HTMLDivElement | null>;
  view: FieldView;
  game: FieldGame;
  side: FieldSide;
  total: number;
  speed: number;
  paused: boolean;
  auto: boolean;
  rush: boolean;
  /** Fewer things to press while there is a lesson. */
  teaching: boolean;
  onLeave: () => void;
  onSpeed: () => void;
  onPause: () => void;
  onAuto: () => void;
  onRush: () => void;
}) {
  const { view, game, side, speed, paused, auto, rush, teaching } = p;
  const [own, foe] = [strengthLeft(view, side) / 10, strengthLeft(view, otherSide(side)) / 10];
  if (view.phase === "over") return null;
  const fight = view.phase === "fight";
  /** The hour of this battle is in the player's hands. */
  const halts = fight && game.canHurry && !teaching;
  const leads = fight && !game.watching && !teaching;
  /** Whoever only looks on has one thing to choose: how fast. It is always at hand. */
  const pace = (
    <button
      type="button"
      className={`fb-round ${game.watching ? "fb-skip" : ""} ${game.watching && speed > 1 ? "on" : ""}`}
      onClick={p.onSpeed}
      aria-label={`Швидкість: ×${speed}`}
    >
      ×{speed}
    </button>
  );
  return (
    <>
      <div ref={p.box} className="fb-top">
        {halts ? (
          <button
            type="button"
            className={`fb-round ${paused ? "on" : ""}`}
            onClick={p.onPause}
            aria-label={paused ? "Далі" : "Пауза"}
          >
            <Icon name={paused ? "play" : "pause"} size={18} />
          </button>
        ) : (
          <Leave onLeave={p.onLeave} />
        )}
        <div className="fb-score">
          <Strength side="own" left={own} />
          <strong>
            {view.phase === "deploy" ? (
              "стрій"
            ) : teaching ? (
              "бій"
            ) : (
              <Clock game={game} total={p.total} tick={view.tick} />
            )}
            {halts && speed > 1 && !game.watching && <small>×{speed}</small>}
          </strong>
          <Strength side="foe" left={foe} />
        </div>
      </div>
      <div className="fb-tools">
        {halts && paused && !game.watching && pace}
        {leads && (paused || auto || !game.canHurry) && (
          <button
            type="button"
            className={`fb-round ${auto ? "on" : ""}`}
            onClick={p.onAuto}
            aria-pressed={auto}
            aria-label="Авто: веде отаман"
          >
            <Icon name="mace" size={20} />
          </button>
        )}
        {(!halts || paused) && !teaching && <SoundSwitch />}
        {halts && paused && <Leave onLeave={p.onLeave} />}
      </div>
      {halts && game.watching && pace}
      {halts && !paused && !game.watching && (
        // The way to the next blow is shortened; a long fight goes on faster, until something bad happens.
        <button
          type="button"
          className={`fb-round fb-skip ${rush ? "on" : ""}`}
          onClick={p.onRush}
          aria-pressed={rush}
          aria-label="Швидше"
        >
          <Icon name="skip" size={20} />
        </button>
      )}
    </>
  );
}

function Leave({ onLeave }: { onLeave: () => void }) {
  return (
    <button type="button" className="fb-round" onClick={onLeave} aria-label="Вийти з бою">
      <Icon name="back" size={18} />
    </button>
  );
}

/** Time left; in a battle by the clock of the server also the time till the next tick. */
function Clock({ game, total, tick }: { game: FieldGame; total: number; tick: number }) {
  const slow = game.online && game.tickSeconds > 10;
  const [, again] = useState(0);
  useEffect(() => {
    if (!slow) return;
    const t = setInterval(() => again((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [slow]);
  return <>{slow ? `тік ${time(game.nextIn)}` : time((total - tick) * game.tickSeconds)}</>;
}
