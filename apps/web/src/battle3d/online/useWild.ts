import type { ArmyView, WildView } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../../api";
import { tellWhere } from "../../location/report";
import { getPosition } from "../../location/store";
import { firstJoin } from "../../map/Joined";
import { sound } from "../../sound/player";
import { server } from "./api";

/** Who waits on the map around the player, and the way to call them. `moved` changes when it is time to look again. */
export function useWild(moved = 0, onJoined?: (army: ArmyView) => void) {
  const [view, setView] = useState<WildView | null>(null);
  const [busy, setBusy] = useState(false);
  /** What came of the last call: who joined and how many, or why not. */
  const [said, setSaid] = useState<{ text: string; troop: string | null } | null>(null);
  /** Somebody of a kind that has never walked with the player. */
  const [joined, setJoined] = useState<{ name: string; troop: string; count: number } | null>(null);
  const look = useCallback(
    () =>
      server
        .wild()
        .then(setView)
        .catch(() => undefined),
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `moved` is the reason to look again
  useEffect(() => {
    void look();
  }, [look, moved]);

  const call = async (band: { cell: string; name: string; troop: string }) => {
    setBusy(true);
    try {
      await tellWhere();
      const at = getPosition();
      const { army, taken } = await server.meet(band.cell, at ? { lat: at.lat, lng: at.lng } : undefined);
      const count = Object.values(taken)[0] ?? 0;
      if (firstJoin(band.troop)) setJoined({ name: band.name, troop: band.troop, count });
      else setSaid({ text: `${band.name}: +${count} до твого війська`, troop: band.troop });
      sound.play("horn", { rate: 1.2, volume: 0.6 });
      sound.shake([20, 40, 60]);
      onJoined?.(army);
      await look();
    } catch (error) {
      setSaid({ text: error instanceof ApiError ? error.message : "Немає зв'язку з сервером.", troop: null });
    } finally {
      setBusy(false);
    }
  };
  const rest = view?.restUntil && new Date(view.restUntil) > new Date() ? view.restUntil : null;
  return { view, busy, said, forget: () => setSaid(null), joined, greet: () => setJoined(null), call, restUntil: rest };
}
