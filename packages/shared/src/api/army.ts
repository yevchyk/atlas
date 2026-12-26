import type { Army, NextBattle } from "../army/army";
import type { Bestiary } from "../army/bestiary";
import type { SlotSquad } from "../army/slots";
import type { Band } from "../army/veterans";
import type { DwellingStock } from "../castle/dwellings";
import type { EstateView } from "../castle/estate";
import type { SpellId } from "../content/field";
import type { PlayerNation } from "../content/models";
import type { WalletChanges } from "../economy/wallet";
import type { LatLng } from "../geo/geo";

/** A building of fighters as its owner sees it. */
export interface DwellingView {
  id: string;
  /** 0 when it is not built yet. */
  level: number;
  /** The player knows how to build it. Those that come from a find need a card first. */
  open: boolean;
  /** It has no place in the castle: nobody comes to it, and those who are there wait. */
  archived: boolean;
  /** Price of the next level; null at the highest one. */
  cost: WalletChanges | null;
  stock: DwellingStock[];
}

/** Somebody who can lead a big battle: the nation's captain or a hero card. */
export interface LeaderView {
  /** `captain` or the id of the card. */
  id: string;
  name: string;
  /** The creature a hero has been made of; null for the captain. */
  title: string | null;
  /** Recipe in content/models. */
  model: string;
  level: number;
  /** What only they can do: a gift from content/battle/field.json. */
  gift: string | null;
  /** The spells they know now, and the next one with the level that teaches it. */
  spells: SpellId[];
  nextSpell: { spell: SpellId; level: number } | null;
  /** The battle they lead now. */
  battleId: string | null;
  /** After a rout they are out until this moment. */
  outUntil: string | null;
}

/** A squad with a name of its own. Its fighters are not among the nameless ones of `army`. */
export interface BandView extends Band {
  id: string;
  /** The battle it is at now. */
  battleId: string | null;
}

/** A band that has fallen to the last fighter: it is remembered, not kept. */
export interface FallenBand {
  id: string;
  troop: string;
  name: string;
  battles: number;
  kills: number;
  traits: string[];
  /** The battle it fell in. */
  where: string;
  at: string;
}

/** The places of a hero or of the castle. */
export interface HolderView {
  /** Id of a leader, or `castle`. */
  id: string;
  most: number;
  here: SlotSquad[];
  /** At a battle now; their places wait for them. */
  away: SlotSquad[];
}

/** GET /army */
export interface ArmyView {
  now: string;
  /** Null until the player has chosen. */
  nation: PlayerNation | null;
  /** The nation can still be changed: nothing is built yet. */
  canChange: boolean;
  army: Army;
  /** Fighters who are at battles now. */
  away: Army;
  /** The houses of the player's nation, and all others that they know. */
  dwellings: DwellingView[];
  estate: EstateView;
  /** Who can lead a big battle, the nation's captain first. */
  leaders: LeaderView[];
  bands: BandView[];
  /** Who stands where: heroes first, the castle last. */
  holders: HolderView[];
  /** Those who have found no place. */
  gate: SlotSquad[];
  /** Level of the building that gives places; 0 without a castle. */
  barracks: number;
  fallen: FallenBand[];
  /** Whom the player has met, by troop. */
  bestiary: Bestiary;
  /** What the next battle is like for this player. */
  next: NextBattle;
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
  /** Or so far must one walk for it, metres. */
  restWalk: number;
  /** Enough have been called today: a walk does not help until the day ends. */
  enough: boolean;
}

/** GET /notes */
export interface NoteView {
  id: number;
  kind: "battle" | "night";
  /** What it is about: a battle id, or "night". */
  ref: string;
  title: string;
  text: string;
  at: string;
  read: boolean;
}
