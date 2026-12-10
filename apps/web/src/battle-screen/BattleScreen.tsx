import type { BattleState } from "@atlas/battle";
import { useEffect, useRef, useState } from "react";
import type { BattleScene } from "./BattleScene";
import { abilityName } from "./sample";

export interface BattleScreenProps {
  /**
   * The battle as the engine has it now. The screen animates the log entries it has not shown yet,
   * so pass each new state as the battle goes on. One screen shows one battle: give it a new React
   * `key` for another battle.
   */
  state: BattleState;
  /** 1 = normal; 2, 4, 8 play faster. */
  speed?: number;
  /** Whose turn it is and which stacks the player may click; shown once animations finish. */
  highlight?: { active: string | null; targets: readonly string[] };
  /** Everything given so far has been animated. */
  onIdle?: () => void;
  onTarget?: (unitId: string) => void;
}

/** The Phaser battle screen inside React. Phaser loads on first use, in its own chunk. */
export function BattleScreen({ state, speed = 1, highlight, onIdle, onTarget }: BattleScreenProps) {
  const parent = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<BattleScene | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const shown = useRef(0);
  const hooks = useRef({ onIdle, onTarget });
  hooks.current = { onIdle, onTarget };
  const firstState = useRef(state);

  useEffect(() => {
    let destroy: (() => void) | null = null;
    let cancelled = false;
    import("./BattleScene")
      .then(({ createBattleGame }) => {
        if (cancelled || !parent.current) return;
        const game = createBattleGame(parent.current, firstState.current.input, {
          onIdle: () => hooks.current.onIdle?.(),
          onTarget: (id) => hooks.current.onTarget?.(id),
          abilityName,
        });
        destroy = game.destroy;
        setScene(game.scene);
      })
      .catch((error: unknown) => setFailed(error instanceof Error ? error.message : String(error)));
    return () => {
      cancelled = true;
      destroy?.();
    };
  }, []);

  useEffect(() => {
    if (!scene) return;
    const fresh = state.log.slice(shown.current);
    shown.current = state.log.length;
    scene.play(fresh, state);
  }, [scene, state]);

  useEffect(() => {
    scene?.setSpeed(speed);
  }, [scene, speed]);

  useEffect(() => {
    scene?.highlight(highlight?.active ?? null, highlight?.targets ?? []);
  }, [scene, highlight]);

  return (
    <div className="battle-screen">
      <div ref={parent} className="battle-canvas" data-ready={scene ? "true" : "false"} />
      {!scene && !failed && <p className="muted">Завантажую екран бою…</p>}
      {failed && <p className="error">Екран бою не запустився: {failed}</p>}
    </div>
  );
}
