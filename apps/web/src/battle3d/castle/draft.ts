import type { FortPlan, FortView } from "@atlas/battle/field";
import type { FortPiece } from "@atlas/shared";

/** What has been drawn and not saved yet. */
export interface Drawing {
  pieces: FortPiece[];
  garrison: FortPlan["garrison"];
  doctrine: FortPlan["doctrine"];
}

/** A drill opens another page, and the drawing waits here for the player to come back from it. */
const drawings = new Map<string, { base: string; drawing: Drawing }>();

/** The fort a drawing was made on: after a siege or on another device it is another one. */
const baseOf = (fort: FortView): string =>
  JSON.stringify([fort.castle, fort.townHall, fort.pieces, fort.garrison, fort.doctrine]);

export const keepDrawing = (fort: FortView, drawing: Drawing): void => {
  drawings.set(fort.castleId, { base: baseOf(fort), drawing });
};

/** The drawing of this very fort, or the fort as it stands. */
export function drawingOf(fort: FortView): Drawing {
  const kept = drawings.get(fort.castleId);
  if (kept?.base === baseOf(fort)) return kept.drawing;
  return { pieces: fort.pieces, garrison: fort.garrison, doctrine: fort.doctrine };
}
