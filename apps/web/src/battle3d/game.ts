import {
  deploy,
  type FieldBattle,
  type FieldContext,
  type FieldEvent,
  type FieldGrid,
  type FieldOrder,
  type FieldResult,
  type FieldSide,
  type FieldView,
  formatOf,
  giveOrder,
  nightId,
  type OrderProblem,
  orderCost,
  otherSide,
  type Point,
  playField,
  type StrategyId,
  setDoctrine,
  startScenario,
  viewField,
} from "@atlas/battle/field";
import type { FieldMap, FieldScenario } from "@atlas/shared";

export interface LogLine {
  tick: number;
  event: FieldEvent;
}

/** A tick shown again: the field after it and what happened in it. */
export interface Shot {
  view: FieldView;
  events: FieldEvent[];
}

/** A battle on the screen, wherever it is played. */
export interface FieldGame {
  readonly id: string;
  readonly side: FieldSide;
  readonly grid: FieldGrid;
  readonly tickSeconds: number;
  /** Ticks between two command points. */
  readonly pointEvery: number;
  /** Goes by the clock of the server and does not stop when the screen is closed. */
  readonly online: boolean;
  /** The player only looks on: the garrison of their castle fights by its doctrine. */
  readonly watching: boolean;
  readonly view: FieldView;
  readonly phase: FieldView["phase"];
  /** Whether the battle can go faster than its clock: nobody else is on the field. */
  readonly canHurry: boolean;
  /** How many times faster it should go now; 0 stops it. */
  pace: number;
  /** It stood still when it was opened. */
  readonly paused: boolean;
  /** The commander gives orders for the player's side too. */
  auto: boolean;
  /** What has happened while the player was away. */
  readonly missed: readonly LogLine[];
  /** The same shown on the field, tick by tick, before the battle goes on; empty when there is nothing to show. */
  readonly replay: readonly Shot[];
  /** What the battle has cost and brought; only for the player's own army. */
  readonly result: FieldResult | null;
  /** Seconds till the next tick. */
  readonly nextIn: number;
  /** After every tick; `seconds` is how long the way to the new places should take on the screen. */
  onTick: ((view: FieldView, events: FieldEvent[], seconds: number) => void) | null;
  /** The player is back after a while: `replay` is ready to be shown. */
  onReplay: (() => void) | null;
  /** The state has changed without a tick. */
  onChange: ((view: FieldView) => void) | null;
  /** Something went wrong with the connection or an order; null when all is well again. */
  onTrouble: ((text: string | null) => void) | null;
  open(): void;
  close(): void;
  advance(seconds: number): void;
  start(): void;
  cost(order: FieldOrder): number;
  order(order: FieldOrder): OrderProblem | null;
  place(squad: string, at: Point, dir?: number): boolean;
  setDoctrine(doctrine: StrategyId): void;
}

/**
 * A battle that runs right here, without a server: the Lab and the demo. The rules are the same package the
 * server uses, so what is seen here is what the server will answer.
 */
export class LocalFieldGame implements FieldGame {
  readonly online = false;
  readonly watching: boolean = false;
  readonly canHurry = true;
  /** Its time is told to it by `advance`, already at the right pace. */
  pace = 1;
  readonly paused = false;
  readonly missed = [];
  readonly replay = [];
  readonly result = null;
  readonly id: string;
  readonly side: FieldSide;
  readonly grid: FieldGrid;
  readonly tickSeconds: number;
  protected battle: FieldBattle;
  private passed = 0;
  view: FieldView;
  /** The commander gives orders for the player's side too. */
  auto = false;
  log: LogLine[] = [];
  onTick: FieldGame["onTick"] = null;
  onReplay: FieldGame["onReplay"] = null;
  onChange: FieldGame["onChange"] = null;
  onTrouble: FieldGame["onTrouble"] = null;

  constructor(
    map: FieldMap,
    readonly scenario: FieldScenario,
    protected readonly context: FieldContext,
    seed: number,
  ) {
    const { battle, grid } = startScenario(map, scenario, context, `local-${seed}`, seed);
    this.battle = battle;
    this.id = battle.id;
    this.grid = grid;
    this.side = scenario.player;
    this.tickSeconds = formatOf(context.rules, battle.format).tickSeconds;
    this.view = viewField(battle, this.side);
  }

  open(): void {}
  close(): void {}

  get nextIn(): number {
    return Math.max(0, this.tickSeconds - this.passed);
  }

  get pointEvery(): number {
    return this.context.rules.command.ticksPerPoint;
  }

  protected refresh(): void {
    this.view = viewField(this.battle, this.side);
  }

  /** Battle seconds pass; whole ticks are played as they come. */
  advance(seconds: number): void {
    if (this.battle.phase === "over") return;
    this.passed += seconds;
    while (this.passed >= this.tickSeconds && this.phase !== "over") {
      this.passed -= this.tickSeconds;
      this.tick();
    }
  }

  start(): void {
    this.passed = 0;
    this.tick();
  }

  get phase(): FieldBattle["phase"] {
    return this.battle.phase;
  }

  private tick(): void {
    const bots: FieldSide[] = this.auto ? [otherSide(this.side), this.side] : [otherSide(this.side)];
    let events: FieldEvent[] = [];
    playField(this.battle, this.grid, this.context, 1, bots, (e) => {
      events = e;
      return undefined;
    });
    for (const event of events)
      if (event.type !== "hit" && event.type !== "clash") this.log.push({ tick: this.battle.tick, event });
    this.refresh();
    this.onTick?.(this.view, events, this.tickSeconds);
  }

  cost(order: FieldOrder): number {
    return orderCost(order, this.context.rules);
  }

  order(order: FieldOrder): OrderProblem | null {
    const problem = giveOrder(this.battle, this.side, order, this.context);
    if (!problem) this.refresh();
    return problem;
  }

  place(squad: string, at: Point, dir?: number): boolean {
    const done = deploy(this.battle, this.grid, squad, at, dir);
    if (done) this.refresh();
    return done;
  }

  setDoctrine(doctrine: StrategyId): void {
    if (this.battle.phase !== "deploy") return;
    setDoctrine(this.battle, this.side, doctrine);
    this.refresh();
  }
}

/** So many ticks before the first blow a night begins to be shown: they are still seen running. */
const LEAD = 3;
/** Whoever has not struck by then has to be shown from the start. */
const WALK_MOST = 40;
const everybody: readonly FieldSide[] = ["attacker", "defender"];

/**
 * The castle fights by itself, as it does at night: the owner only looks on. The long walk to its walls has
 * happened already, unseen: the same battle, tick for tick, from a moment before the first blow.
 */
export class WatchedFieldGame extends LocalFieldGame {
  override readonly watching = true;
  override auto = true;

  constructor(map: FieldMap, scenario: FieldScenario, context: FieldContext, seed: number) {
    super(map, scenario, context, seed);
    const ahead = structuredClone(this.battle);
    let met = false;
    playField(ahead, this.grid, context, WALK_MOST, everybody, (events) => {
      met = events.some((e) => e.type === "hit" || e.type === "clash");
      return met;
    });
    playField(this.battle, this.grid, context, met ? Math.max(1, ahead.tick - LEAD) : 1, everybody);
    this.refresh();
  }
}

/** A battle for practice, played on this device from a chance of its own. At night the castle fights alone. */
export function playedHere(map: FieldMap, scenario: FieldScenario, context: FieldContext): LocalFieldGame {
  const Game = scenario.id === nightId ? WatchedFieldGame : LocalFieldGame;
  return new Game(map, scenario, context, Math.floor(Math.random() * 1e9));
}
