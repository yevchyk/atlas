import type { Army, BattleFormatId, ResourceId } from "@atlas/shared";
import type { StrategyId } from "../strategies";
import type { FieldEvent, FieldSide } from "./types";
import type { FieldView } from "./watch";

/** What the server and the client tell each other about a big battle. */

/** POST /field/battles */
export interface FieldStart {
  scenario: string;
  /** `own`: my fighters, with losses and rewards. `scenario`: the army of the scenario, a try-out. */
  army: "own" | "scenario";
  format?: BattleFormatId;
  /** My squads; not needed with the army of the scenario. */
  squads: Array<{ troop: string; count: number }>;
}

/** POST /field/battles/:id/begin: the squads stand where the player wants them, the clock starts. */
export interface FieldBegin {
  doctrine: StrategyId;
  places: Array<{ squad: string; x: number; y: number; dir?: number }>;
}

export interface FieldResult {
  /** Own fighters by troop: who came home (with those who were healed) and who did not. */
  home: Army;
  lost: Army;
  /** Beaten enemies who joined. */
  joined: Army;
  loot: Partial<Record<ResourceId, number>>;
  /** A hidden building whose card was found. */
  card: string | null;
}

export interface FieldBattleSummary {
  id: string;
  scenario: string;
  side: FieldSide;
  army: "own" | "scenario";
  format: BattleFormatId;
  status: "active" | "finished";
  tick: number;
  tickSeconds: number;
  /** Null while the squads take places and when the battle is over. */
  nextTickAt: string | null;
  winner: FieldSide | "draw" | null;
  /** Command points now, and what is left of both armies, in percent. */
  points: number;
  own: number;
  foe: number;
  createdAt: string;
}

/** GET /field/battles/:id */
export interface FieldBattleReply extends FieldBattleSummary {
  /** The server's clock, to count the time till the next tick on a phone whose clock is wrong. */
  now: string;
  auto: boolean;
  view: FieldView;
  /** What has happened since the tick the client asked about. */
  events: Array<{ tick: number; event: FieldEvent }>;
  result: FieldResult | null;
}
