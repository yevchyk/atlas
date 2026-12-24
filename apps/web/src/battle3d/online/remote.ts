import {
  deploy,
  type FieldBattleReply,
  type FieldContext,
  type FieldEvent,
  type FieldGrid,
  type FieldOrder,
  type FieldResult,
  type FieldSide,
  type FieldStage,
  type FieldView,
  frameView,
  giveOrder,
  type OrderProblem,
  orderCost,
  type Point,
  prepareField,
  type StrategyId,
  scenarioMap,
  setDoctrine,
} from "@atlas/battle/field";
import type { FieldMap } from "@atlas/shared";
import { ApiError } from "../../api";
import type { FieldGame, LogLine, Shot } from "../game";
import { problems } from "../words";
import { server } from "./api";

/** On the screen squads walk for so long at most: a tick of five minutes would look like standing still. */
const WALK = 10;
/** After a long absence squads come to their new places quickly. */
const CATCH_UP = 2.5;
/** A replay is not longer than so many ticks; of a longer absence every second or third one is shown. */
const SHOTS = 32;
/** Ask a moment after the tick, when the server has surely played it. */
const LATE = 120;
const RETRY = 3000;
/** How often to look whether the besieger has begun. */
const LINE_UP = 15_000;

/** The ticks a player has missed, as pictures of the field; today's state is not among them. */
export function shotsOf({ film, view, events }: Pick<FieldBattleReply, "film" | "view" | "events">): Shot[] {
  const past = film.filter((f) => f.tick < view.tick);
  const step = Math.ceil(past.length / SHOTS) || 1;
  return past
    .filter((_, i) => i % step === step - 1 || i === past.length - 1)
    .map((frame, i, shown) => {
      const from = shown[i - 1]?.tick ?? 0;
      return {
        view: frameView(view, frame),
        events: events
          .filter((e) => e.tick > from && e.tick <= frame.tick && e.event.type !== "over")
          .map((e) => e.event),
      };
    });
}

/** The part of the server this game talks to, so that tests can stand in for it. */
export type BattleServer = Pick<typeof server, "battle" | "begin" | "order" | "auto" | "hurry" | "pause">;

/**
 * A battle that lives on the server. The screen shows orders at once and asks for the new state after every
 * tick; the server says the last word.
 */
export class RemoteFieldGame implements FieldGame {
  readonly online = true;
  readonly watching: boolean;
  readonly canHurry: boolean;
  readonly paused: boolean;
  readonly side: FieldSide;
  readonly grid: FieldGrid;
  readonly tickSeconds: number;
  readonly id: string;
  view: FieldView;
  result: FieldResult | null;
  missed: LogLine[] = [];
  replay: Shot[] = [];
  onTick: FieldGame["onTick"] = null;
  onReplay: FieldGame["onReplay"] = null;
  onChange: FieldGame["onChange"] = null;
  onTrouble: FieldGame["onTrouble"] = null;
  /** Called with the last tick the player has seen. */
  onSeen: ((tick: number) => void) | null = null;

  private led: boolean;
  private hurries: number;
  private nextTickAt: number | null;
  /** How far the clock of the server is ahead of this device, milliseconds. */
  private ahead: number;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private isOpen = false;
  /** Requests on their way: the state in an answer may not know about them yet. */
  private sending = 0;

  constructor(
    map: FieldMap,
    readonly scenario: FieldStage,
    private readonly context: FieldContext,
    reply: FieldBattleReply,
    private readonly from: BattleServer = server,
  ) {
    this.id = reply.id;
    this.side = reply.side;
    this.watching = !reply.mine;
    this.canHurry = reply.mine && reply.kind !== "siege";
    this.paused = reply.paused;
    this.hurries = reply.paused ? 0 : 1;
    this.grid = prepareField(scenarioMap(map, scenario));
    this.tickSeconds = reply.tickSeconds;
    this.view = reply.view;
    this.result = reply.result;
    this.led = reply.auto;
    this.ahead = Date.parse(reply.now) - Date.now();
    this.nextTickAt = reply.nextTickAt ? Date.parse(reply.nextTickAt) : null;
    this.missed = reply.events.filter((e) => e.event.type !== "hit" && e.event.type !== "clash");
    this.replay = shotsOf(reply);
  }

  get phase(): FieldView["phase"] {
    return this.view.phase;
  }

  get pointEvery(): number {
    return this.context.rules.command.ticksPerPoint;
  }

  get nextIn(): number {
    return this.nextTickAt === null ? 0 : Math.max(0, (this.nextTickAt - Date.now() - this.ahead) / 1000);
  }

  get auto(): boolean {
    return this.led;
  }

  set auto(on: boolean) {
    if (on === this.led || this.watching) return;
    this.led = on;
    this.send(() => this.from.auto(this.id, on, this.view.tick));
  }

  get pace(): number {
    return this.hurries;
  }

  set pace(times: number) {
    if (times === this.hurries || !this.canHurry) return;
    const turned = (times === 0) !== (this.hurries === 0);
    this.hurries = times;
    if (turned) this.send(() => this.from.pause(this.id, times === 0, this.view.tick));
    this.plan();
  }

  /** At a double pace every tick is asked for in half its time; at a higher one several come together. */
  private get stride(): { ticks: number; seconds: number } | null {
    if (this.hurries <= 1 || this.view.phase !== "fight") return null;
    const ticks = Math.min(3, Math.ceil(this.hurries / 2));
    return { ticks, seconds: this.tickSeconds / 2 };
  }

  open(): void {
    this.isOpen = true;
    document.addEventListener("visibilitychange", this.wake);
    this.onSeen?.(this.view.tick);
    this.plan();
  }

  close(): void {
    this.isOpen = false;
    document.removeEventListener("visibilitychange", this.wake);
    clearTimeout(this.timer);
  }

  /** The phone comes out of the pocket. */
  private readonly wake = () => {
    if (document.hidden) clearTimeout(this.timer);
    else if (this.goesOn) this.ask();
  };

  /** Whether the server will have something new without this player doing anything. */
  private get goesOn(): boolean {
    if (this.view.phase === "fight") return this.hurries > 0;
    return this.watching && this.view.phase === "deploy";
  }

  private plan(wait?: number): void {
    clearTimeout(this.timer);
    if (!this.isOpen || !this.goesOn || document.hidden) return;
    const { stride } = this;
    const usual = stride ? stride.seconds * 1000 : this.view.phase === "deploy" ? LINE_UP : this.nextIn * 1000 + LATE;
    this.timer = setTimeout(() => this.ask(), Math.max(250, wait ?? usual));
  }

  private ask(): void {
    clearTimeout(this.timer);
    const { stride } = this;
    const answer = stride
      ? this.from.hurry(this.id, stride.ticks, this.view.tick)
      : this.from.battle(this.id, this.view.tick);
    answer
      .then((reply) => this.take(reply))
      .catch(() => {
        this.onTrouble?.("Немає зв'язку. Бій триває, пробую ще раз");
        this.plan(RETRY);
      });
  }

  private send(request: () => Promise<FieldBattleReply>): void {
    this.sending += 1;
    request()
      .then((reply) => {
        this.sending -= 1;
        this.take(reply);
      })
      .catch((error: unknown) => {
        this.sending -= 1;
        const problem = error instanceof ApiError ? (error.details.problem as OrderProblem | undefined) : undefined;
        this.onTrouble?.(
          problem ? problems[problem] : error instanceof ApiError ? error.message : "Немає зв'язку. Спробуй ще раз",
        );
        // What was shown in advance did not happen: ask how things really are.
        if (this.isOpen) this.ask();
      });
  }

  /** The newest word of the server. */
  private take(reply: FieldBattleReply): void {
    const passed = reply.tick - this.view.tick;
    const ended = reply.view.phase === "over" && this.view.phase !== "over";
    // An answer that was overtaken by another one, or one that does not know about an order on its way.
    if (passed < 0 || (passed === 0 && !ended && this.sending > 0)) return;
    const begun = this.view.phase === "deploy" && reply.view.phase !== "deploy";
    this.view = reply.view;
    this.result = reply.result;
    if (this.sending === 0) this.led = reply.auto;
    this.ahead = Date.parse(reply.now) - Date.now();
    this.nextTickAt = reply.nextTickAt ? Date.parse(reply.nextTickAt) : null;
    this.onTrouble?.(null);
    if (passed > 0 || ended) {
      const long = passed > 3 && !begun;
      if (long) {
        this.missed = reply.events.filter((e) => e.event.type !== "hit" && e.event.type !== "clash");
        this.replay = shotsOf(reply);
        this.onReplay?.();
      }
      // After an absence only the last moments are shown on the field; the rest is told in words.
      const events: FieldEvent[] = reply.events.filter((e) => !long || e.tick === reply.tick).map((e) => e.event);
      this.onTick?.(this.view, events, long ? CATCH_UP : (this.stride?.seconds ?? Math.min(WALK, this.tickSeconds)));
      if (this.isOpen) this.onSeen?.(reply.tick);
    } else this.onChange?.(this.view);
    this.plan();
  }

  advance(): void {}

  start(): void {
    const places = this.view.squads
      .filter((s) => s.side === this.side)
      .map((s) => ({ squad: s.id, x: s.x, y: s.y, dir: s.dir }));
    const { doctrine } = this.view.sides[this.side];
    this.send(() => this.from.begin(this.id, { doctrine, places }));
  }

  cost(order: FieldOrder): number {
    return orderCost(order, this.context.rules);
  }

  order(order: FieldOrder): OrderProblem | null {
    const next = structuredClone(this.view);
    const problem = giveOrder(next, this.side, order, this.context);
    if (problem) return problem;
    this.view = next;
    this.send(() => this.from.order(this.id, order, this.view.tick));
    return null;
  }

  place(squad: string, at: Point, dir?: number): boolean {
    if (this.view.squads.find((s) => s.id === squad)?.side !== this.side) return false;
    const next = structuredClone(this.view);
    if (!deploy(next, this.grid, squad, at, dir)) return false;
    this.view = next;
    return true;
  }

  setDoctrine(doctrine: StrategyId): void {
    if (this.view.phase !== "deploy") return;
    const next = structuredClone(this.view);
    setDoctrine(next, this.side, doctrine);
    this.view = next;
  }
}
