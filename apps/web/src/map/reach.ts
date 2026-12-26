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
