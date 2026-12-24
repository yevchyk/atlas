import type { ArmyView, PlayerNation } from "@atlas/shared";
import { useEffect, useMemo, useState } from "react";
import { roster, sources } from "../battle3d/data";
import { server } from "../battle3d/online/api";
import { CastleTown, type CastleTownProps } from "./CastleTown";

/** Until a nation is chosen the town stands as most of the land builds. */
const usual: PlayerNation = "volnytsia";

/** The player's own town: what the server says about the castle and the army, over the content of the game. */
export function HomeTown({
  army,
  ...rest
}: Omit<CastleTownProps, "nation" | "dwellings" | "from" | "known"> & { army: ArmyView }) {
  const [forged, setForged] = useState<Awaited<ReturnType<typeof server.fighters>>>([]);
  useEffect(() => {
    // Without the fighters an admin has made the town still stands and works.
    server.fighters().then(setForged, () => undefined);
  }, []);
  const known = useMemo(
    () =>
      roster(
        [],
        forged.map((f) => f.fighter),
      ),
    [forged],
  );
  const from = useMemo(() => sources(forged.filter((f) => !f.retired).map((f) => f.fighter)), [forged]);
  return <CastleTown {...rest} nation={army.nation ?? usual} dwellings={army.dwellings} from={from} known={known} />;
}
