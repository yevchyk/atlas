import type { Army } from "../army/army";
import type { DwellingStock } from "../castle/dwellings";
import type { PlayerNation } from "../content/campaign";
import type { WalletChanges } from "../economy/wallet";
import type { LatLng } from "../geo/geo";

/** A building of fighters as its owner sees it. */
export interface DwellingView {
  id: string;
  /** 0 when it is not built yet. */
  level: number;
  /** Hidden buildings need a card first. */
  open: boolean;
  /** Price of the next level; null at the highest one. */
  cost: WalletChanges | null;
  stock: DwellingStock[];
}

/** GET /army */
/** Somebody who can lead a big battle: the nation's captain or a hero card. */
export interface LeaderView {
  /** `captain` or the id of the card. */
  id: string;
  name: string;
  /** Recipe in content/models. */
  model: string;
  level: number;
  /** The battle they lead now. */
  battleId: string | null;
  /** After a rout they are out until this moment. */
  outUntil: string | null;
}

export interface ArmyView {
  now: string;
  /** Null until the player has chosen. */
  nation: PlayerNation | null;
  /** The nation can still be changed: nothing is built yet. */
  canChange: boolean;
  army: Army;
  /** Fighters who are at battles now. */
  away: Army;
  dwellings: DwellingView[];
  /** Who can lead a big battle, the nation's captain first. */
  leaders: LeaderView[];
}

/** GET /army/wild: who waits around the player. */
export interface WildView {
  /** Null when the server does not know where the player is now. */
  bands: Array<{
    cell: string;
    at: LatLng;
    troop: string;
    name: string;
    count: number;
    until: string;
    steps: number;
  }> | null;
  /** When the player can meet the next band; null when now. */
  restUntil: string | null;
  /** From how many cells away a band can be called. */
  takeSteps: number;
}

/** GET /notes */
export interface NoteView {
  id: number;
  kind: "battle";
  /** What it is about: a battle id. */
  ref: string;
  title: string;
  text: string;
  at: string;
  read: boolean;
}
