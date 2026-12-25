import type { FieldStage } from "@atlas/battle/field";
import type { FieldMap } from "@atlas/shared";
import { useEffect, useState } from "react";
import { firstBattle, loadMap, type Roster } from "../data";
import { FieldBattle } from "../FieldBattle";
import { type FieldGame, LocalFieldGame } from "../game";
import type { Gift } from "../Result";
import { learned } from "./learned";

/** So long a player waits for their own street; then the battle starts on a ready one. */
const PATIENCE = 9_000;

/** The first battle: three minutes, on the player's own street when the server can cut one. Nothing is at stake. */
export function FirstBattle(p: {
  known: Roster;
  /** The streets around the player. */
  street?: () => Promise<FieldMap>;
  /** Where the way goes on. */
  next: string;
  /** What the captain gives for the victory; the same function every time. */
  onGift?: () => Promise<Gift>;
  onLeave: () => void;
}) {
  const { known, street } = p;
  const [running, setRunning] = useState<{ map: FieldMap; scenario: FieldStage; game: FieldGame } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    const start = async () => {
      const late = new Promise<null>((r) => setTimeout(r, PATIENCE, null));
      const own = street ? await Promise.race([street().catch(() => null), late]) : null;
      const map = own ?? (await loadMap(firstBattle.map));
      const { zones: _, ...rest } = firstBattle;
      const scenario = own ? { ...rest, map: own.id, name: `Перший бій: ${own.name}` } : firstBattle;
      if (gone) return;
      const game = new LocalFieldGame(map, scenario, known.context, Math.floor(Math.random() * 1e9));
      setRunning({ map, scenario, game });
    };
    start().catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
    };
  }, [street, known]);

  if (failed || !running) {
    return (
      <div className="fb">
        <div className="fb-center fb-panel">
          {failed ? <p role="alert">Поле не завантажилось. Перевір зв'язок.</p> : <p>Шукаємо твою вулицю…</p>}
          <button type="button" className="fb-main" onClick={p.onLeave}>
            Назад
          </button>
        </div>
      </div>
    );
  }
  return (
    <FieldBattle
      {...running}
      roster={known}
      school
      next={p.next}
      {...(p.onGift ? { onGift: p.onGift } : {})}
      onLeave={() => {
        // Whoever turned back half way is asked again.
        if (running.game.view.phase === "over") learned.set();
        p.onLeave();
      }}
    />
  );
}
