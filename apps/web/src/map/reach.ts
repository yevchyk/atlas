import rules from "../../../../content/world/reach.json";
import { far } from "../ui/words";

/** The circle around the player, the same for everything on the map: whatever lies in it can be taken. Metres. */
export const REACH: number = rules.metres;
export const inCircle = (metres: number): boolean => metres <= REACH;
/** The way to something: so much is left to walk until the circle covers it. */
export const way = (metres: number): string => (inCircle(metres) ? "У твоєму колі" : `Іти ${far(metres - REACH)}`);
