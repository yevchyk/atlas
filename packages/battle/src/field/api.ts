import type {
  Army,
  BattleFormatId,
  CastleSide,
  DuelScore,
  FieldMap,
  FieldScenario,
  FortPiece,
  Guard,
  LngLat,
  PlayerNation,
  ResourceId,
  SpellId,
  SquadBand,
  StructureKind,
} from "@atlas/shared";
import type { StrategyId } from "../strategies";
import type { FieldFrame } from "./film";
import type { CastleGround } from "./fort";
import type { SideWay } from "./ground";
import type { FieldStage } from "./scenario";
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
  squads: SentSquads;
  /** `captain` or a hero card; the most experienced free leader when nobody is named. */
  leader?: string;
  /** With my own fighters: how strong an enemy I ask for, by id of a stake of the campaign. */
  stake?: string;
}
/** GET /field/home: the streets by the player's own castle and where on them it stands. */
export interface HomeField {
  map: FieldMap;
  castle: { x: number; y: number };
}
export type OwnSquads = Array<{ troop: string; count: number }>;
/** With `band` it is a squad with a name; those in `count` it does not have yet are recruits from home. */
export type SentSquads = Array<{ troop: string; count: number; band?: string }>;

/** POST /field/lairs/:id: a battle on the streets around a lair the player stands at. */
export interface LairAttack {
  squads: SentSquads;
  leader?: string;
}

/** GET /field/lairs/:id: who sits there and what stands in the way of a battle. */
export interface LairPreview {
  id: string;
  name: string;
  /** What to do about them, in one line. */
  hint: string;
  level: number;
  format: BattleFormatId;
  /** The beasts; only roughly how many. */
  squads: OwnSquads;
  /** Whose face the lair has on the map: a troop. */
  face: string;
  worth: number;
  loot: Partial<Record<ResourceId, number>>;
  /** Whoever comes with an army no stronger than this carries so much more away. */
  bold: { worth: number; loot: Partial<Record<ResourceId, number>> };
  problem: string | null;
}

export type FieldScenarioSquads = FieldScenario["attacker"]["squads"];

/** Squads with a name of their own as they stand on the field, with everything they have learned. */
export type NamedSquads = Array<{ troop: string; count: number; band: SquadBand }>;

/** GET /field/fort: the ground around the player's castle, the ways to it and what stands on it. */
export interface FortView extends Pick<CastleGround, "side" | "ways" | "fronts"> {
  castleId: string;
  owner: string;
  nation: PlayerNation;
  map: FieldMap;
  castle: { x: number; y: number; size: number };
  townHall: number;
  /** Level of the building that gives the yard and says how much may stand in it. */
  masonry: number;
  pieces: FortPiece[];
  /** A sensible fort for this ground, for those who do not want to draw. */
  ready: FortPiece[];
  /** Who stands in the places of the castle now. */
  garrison: OwnSquads;
  /** Named squads at home: they come to the walls by themselves when the night horde does. */
  bands: NamedSquads;
  /** Townsfolk who stand by the castle in any case. */
  militia: OwnSquads;
  doctrine: StrategyId;
  /** Somebody is at the walls now: nothing can be changed. */
  besieged: boolean;
}

/** PUT /field/fort */
export interface FortPlan {
  pieces: FortPiece[];
  doctrine: StrategyId;
}

/** GET /field/night: how the last night went for the player's castle. */
export interface NightView {
  last: {
    /** Of the morning: 2026-12-25. */
    date: string;
    /** The people of the castle: it is their joy or grief that is painted. */
    nation: PlayerNation;
    horde: string;
    /** Its banner has the same name. */
    hordeId: string;
    /** What helps against such a horde. */
    advice: string;
    won: boolean;
    /** Nights in a row, this one included; 0 after a defeat. */
    held: number;
    best: number;
    worth: number;
    /** What was left of the defenders and of the horde, in percent. */
    own: number;
    foe: number;
    /** Pieces of the fort that fell. */
    broken: number;
    loot: Partial<Record<ResourceId, number>>;
    /** Those of the horde who stay with the castle. */
    joined: Army;
    /** The named squad that did the most on the walls, and what the night has taught it. */
    star?: BandNews;
    /** The owner has taken what the night brought. */
    seen: boolean;
    replay: boolean;
  } | null;
}

/** GET /field/night/plan: who comes tonight. */
export interface NightPlan {
  strikesAt: string;
  horde: {
    /** Its banner has the same name. */
    id: string;
    name: string;
    way: string;
    about: string;
    advice: string;
    doctrine: StrategyId;
    squads: OwnSquads;
  };
  format: BattleFormatId;
  worth: number;
  /** Steps of strength of this horde: the phone counts from here how many nights the walls hold. */
  wave: number;
  /** The garrison that is at home now, with the townsfolk. */
  own: number;
  /** The watch has rehearsed this night at the walls as they stand: how often they held. */
  odds: { held: number; tries: number };
  /** Nights held in a row before this one. */
  held: number;
  loot: Partial<Record<ResourceId, number>>;
  /** Held so many nights more, a part of the horde stays with the castle. */
  staysIn: number;
}

/** GET /field/night/replay: the same rules and the same seed give the same night. */
export interface NightReplay {
  map: FieldMap;
  scenario: FieldScenario;
  seed: number;
}

/** GET /field/yard: the player's own fort on the map of the city. */
export interface YardOnMap {
  lines: Array<{ kind: StructureKind; line: LngLat[] }>;
  points: Array<{ kind: StructureKind; at: LngLat }>;
}

/** GET /field/site: how a castle could be reached if it stood at one of the offered places; null: no room for a yard. */
export interface SiteGround {
  ways: Record<CastleSide, SideWay> | null;
}

/** One side of somebody's castle: how to get there, and what stands on it. */
export interface SidePreview {
  side: CastleSide;
  way: SideWay;
  walls: number;
  gates: number;
  moats: number;
  towers: number;
  /** Who meets an army that comes from here. */
  worth: number;
}

/** POST /field/castles/:id: the army and the side it comes from; the easiest one when none is named. */
export interface SiegeAttack extends LairAttack {
  side?: CastleSide;
}

/** GET /field/castles/:id: somebody's castle as a scout sees it. Traps and the garrison's squads stay hidden. */
export interface CastlePreview {
  id: string;
  owner: string;
  format: BattleFormatId;
  /** How wide the yard is, metres. */
  yard: number;
  /** The side an army gets to most easily. */
  side: CastleSide;
  sides: SidePreview[];
  walls: number;
  towers: number;
  /** Rounded: a scout counts fires, not heads. */
  worth: number;
  cost: Partial<Record<ResourceId, number>>;
  problem: string | null;
}

/** GET /field/castles/:id/duel: who would come out of somebody's castle for a friendly battle. */
export interface DuelPreview {
  id: string;
  owner: string;
  /** Kinds of their fighters, each once, in the order they come out. */
  foes: string[];
  format: BattleFormatId;
  /** Their strength, percent of that of the guest. */
  even: number;
  /** For a victory; empty when practice pays nothing more today. */
  loot: Partial<Record<ResourceId, number>>;
  score: DuelScore;
}

/** GET /guards/sight: a sight of the city, as it is now for whoever stands at it. */
export interface GuardPreview {
  sight: string;
  name: string;
  /** Who stands there; null for nobody. From afar only what the news of the city say. */
  guard: Guard | null;
  /** For whom the player stands. */
  nation: PlayerNation;
  /** What those who stand there say to the player. */
  call: string | null;
  /** Somebody else's guard, when there is one: who would come out. */
  foe: {
    name: string;
    squads: OwnSquads;
    worth: number;
    format: BattleFormatId;
    /** For a victory; empty when practice pays nothing more today. */
    loot: Partial<Record<ResourceId, number>>;
  } | null;
  /** So many times more today the player can stand guard or strengthen their own. */
  left: number;
  problem: string | null;
}

/** GET /field/battles/:id/stage: the ground of a battle that is not a scenario of the game's content. */
export interface FieldStageReply {
  map: FieldMap;
  stage: FieldStage;
}

/** POST /field/battles/:id/begin: the squads stand where the player wants them, the clock starts. */
export interface FieldBegin {
  doctrine: StrategyId;
  places: Array<{ squad: string; x: number; y: number; dir?: number }>;
}

/** What the battle has changed for a squad with a name, or for one that has just got it. */
export interface BandNews {
  what: "named" | "wiser" | "fallen";
  name: string;
  troop: string;
  /** Ids of the traits it has earned here. */
  traits: string[];
  /** Its new rank, when the battle has raised it. */
  rank?: number;
  scar?: boolean;
  /** How many enemies it has felled: told about the best on the walls at night. */
  kills?: number;
}

/** A leader has reached a new level: what it has brought. */
export interface LeaderGrowth {
  level: number;
  learned: SpellId | null;
}

export interface FieldResult {
  /** Own fighters by troop: who came home (with those who were healed) and who did not. */
  home: Army;
  lost: Army;
  /** Beaten enemies who joined. */
  joined: Army;
  loot: Partial<Record<ResourceId, number>>;
  /** Kinds of beasts beaten for the first time ever; the prize for them is in the loot. */
  firsts?: string[];
  /** What a small army against a lair has earned on top; it is in the loot too. */
  bold?: Partial<Record<ResourceId, number>>;
  /** A stake of the campaign that has paid more than usual. */
  stake?: string;
  /** A practice battle beyond the paid ones of the day: it only teaches. */
  unpaid?: boolean;
  /** A hidden building whose card was found. */
  card: string | null;
  /** It is a golden one, from the boss of a great lair or the beast of the day: a house of any nation or of none. */
  golden?: true;
  /** What the leader has learned, and whether they are out for a while. */
  leader?: { name: string; xp: number; out: boolean; grown?: LeaderGrowth };
  bands?: BandNews[];
  /**
   * A friendly battle: who the other one is, their castle and one's own to call them back to, and how often each of
   * the two has won by now.
   */
  duel?: DuelScore & { rival: string; castle: string | null; home: string | null };
  /** A battle for a sight of the city: who stood there and who does now. */
  guard?: { before: Guard | null; after: Guard | null };
  /** For the owner of a castle that was taken: what was carried away, and how many pieces of the fort lie broken. */
  taken?: Partial<Record<ResourceId, number>>;
  broken?: number;
}

/**
 * A scenario of the content, a lair on the map, somebody's castle, a friendly battle beside it, or a sight of the
 * city that nations contend for.
 */
export type FieldBattleKind = "scenario" | "lair" | "siege" | "duel" | "guard";

export interface FieldBattleSummary {
  id: string;
  kind: FieldBattleKind;
  /** «Варта»: the sight it is fought for, as long as the server remembers it. */
  sight?: string;
  /** False for the owner of a castle that is besieged or has a guest at arms: they watch, others fight for them. */
  mine: boolean;
  scenario: string;
  name: string;
  side: FieldSide;
  army: "own" | "scenario";
  format: BattleFormatId;
  status: "active" | "finished";
  tick: number;
  tickSeconds: number;
  /** Null while the squads take places, while the battle stands still and when it is over. */
  nextTickAt: string | null;
  /** The player has stopped the clock. */
  paused: boolean;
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
  /** How the field looked after each of the ticks they have missed; empty when it was only one. */
  film: FieldFrame[];
  result: FieldResult | null;
}
