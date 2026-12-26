import type { ArmyView, PlayerNation } from "@atlas/shared";
import { CastleTown, type CastleTownProps } from "./CastleTown";
import { useKnown } from "./known";

/** Until a nation is chosen the town stands as most of the land builds. */
const usual: PlayerNation = "volnytsia";

/** The player's own town: what the server says about the castle and the army, over the content of the game. */
export function HomeTown({
  army,
  ...rest
}: Omit<CastleTownProps, "nation" | "dwellings" | "estate" | "from" | "known"> & { army: ArmyView }) {
  const { dwellings, estate } = army;
  return <CastleTown {...rest} {...useKnown()} nation={army.nation ?? usual} dwellings={dwellings} estate={estate} />;
}
