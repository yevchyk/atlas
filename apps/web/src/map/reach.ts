import type { LatLng } from "@atlas/shared";
import rules from "../../../../content/world/reach.json";
import { far } from "../ui/words";

/** The circle around the player, the same for everything on the map: whatever lies in it can be taken. Metres. */
export const REACH: number = rules.metres;
/** What stands on the line stands in the circle: nobody walks the last ten metres of a map. The server allows more. */
const LINE = 15;
export const inCircle = (metres: number): boolean => metres <= REACH + LINE;
/** The way to something: so much is left to walk until the circle covers it. `over` a river it is on the other bank. */
export const way = (metres: number, over = false): string =>
  inCircle(metres) ? "У твоєму колі" : `Іти ${far(metres - REACH)}${over ? ", на той берег" : ""}`;

const DEGREE = 111_320;
/** Whether something that carries words lies where the words of the circle would go: half of the circle and its edge. */
function crowded(here: LatLng, boards: readonly LatLng[], half: "low" | "high"): boolean {
  return boards.some(({ lat, lng }) => {
    const up = (lat - here.lat) * DEGREE * (half === "high" ? 1 : -1);
    const side = Math.abs((lng - here.lng) * DEGREE * Math.cos((here.lat * Math.PI) / 180));
    return up > REACH * 0.45 && up < REACH * 1.4 && side < REACH * 1.1;
  });
}
/** The words of the circle lie along its lower half, unless the names of sights are there and the upper one is free. */
export const mottoHigh = (here: LatLng, boards: readonly LatLng[]): boolean =>
  crowded(here, boards, "low") && !crowded(here, boards, "high");
