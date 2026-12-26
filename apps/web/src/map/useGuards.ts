import type { Guard, PlayerNation } from "@atlas/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { server } from "../battle3d/online/api";
import { type GuardNews, getMet, guardCode, guardRules, guardsOf, meetGuard } from "./guards";
import type { Landmark } from "./landmarks";

export interface Guards {
  /** Sights that have a guard at all, and who stands there: null for nobody. */
  at: ReadonlyMap<string, Guard | null>;
  /** The same for the icons of the map. */
  codes: ReadonlyMap<string, string>;
  /** The player has seen with their own eyes who stands at a sight. */
  meet: (id: string, guard: Guard | null) => void;
}

/**
 * Who stands guard at the sights around. The phone counts it by itself; the server only tells what neighbours have
 * changed. Whoever has no side yet (`own` is null) is not bothered with it.
 */
export function useGuards(sights: readonly Landmark[], own: PlayerNation | null, reports: number): Guards {
  const on = guardRules.on && own !== null;
  const [known, setKnown] = useState<{ news: GuardNews; met: ReturnType<typeof getMet>; now: number }>(() => ({
    ...{ news: new Map(), met: getMet() },
    now: Date.now(),
  }));
  // Every report is a reason to ask again.
  useEffect(() => {
    if (!on || reports === 0) return;
    let gone = false;
    server.guards().then(
      (list) => {
        if (!gone) setKnown({ news: new Map(list.map((g) => [g.sight, g.guard])), met: getMet(), now: Date.now() });
      },
      // Without the news the week goes on as it would by itself.
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, [on, reports]);
  const at = useMemo(
    () => (on ? guardsOf(sights, known.news, known.met, known.now) : new Map<string, Guard | null>()),
    [on, sights, known],
  );
  const codes = useMemo(() => new Map([...at].map(([id, guard]) => [id, guardCode(guard, own)])), [at, own]);
  const meet = useCallback((id: string, guard: Guard | null) => {
    meetGuard(id, guard);
    setKnown((old) => ({ ...old, met: getMet(), now: Date.now() }));
  }, []);
  return { at, codes, meet };
}
