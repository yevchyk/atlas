import type { TroopSources } from "@atlas/shared";
import { useEffect, useMemo, useState } from "react";
import { type Roster, roster, sources } from "../battle3d/data";
import { server } from "../battle3d/online/api";

/** Fighters and houses of the game, together with those the forge has added. */
export function useKnown(): { known: Roster; from: TroopSources } {
  const [forged, setForged] = useState<Awaited<ReturnType<typeof server.fighters>>>([]);
  useEffect(() => {
    // Without the fighters an admin has made the castle still stands and works.
    server.fighters().then(setForged, () => undefined);
  }, []);
  return useMemo(
    () => ({
      known: roster(
        [],
        forged.map((f) => f.fighter),
      ),
      from: sources(forged.filter((f) => !f.retired).map((f) => f.fighter)),
    }),
    [forged],
  );
}
