import { readFileSync } from "node:fs";
import {
  type FieldBattle,
  type FieldBattleReply,
  type FieldFrame,
  filmFor,
  giveOrder,
  playField,
  shoot,
  startScenario,
  viewField,
} from "@atlas/battle/field";
import { type BandView, fieldMapSchema } from "@atlas/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api";
import { roster, scenarios } from "../data";
import { leftAtHome, strongest } from "../squads";
import { type BattleServer, RemoteFieldGame } from "./remote";

const scenario = scenarios.find((s) => s.id === "rynok-streets") as (typeof scenarios)[number];
const map = fieldMapSchema.parse(
  JSON.parse(readFileSync(new URL("../../../../../content/battle/fields/rynok.json", import.meta.url), "utf8")),
);
const { context, troops } = roster([], []);

/** A server in a box: the same engine, a clock of its own and a wire that can break. */
function box() {
  const { battle, grid } = startScenario(map, { ...scenario, format: "medium" }, context, "b", 5);
  const state = {
    battle: battle as FieldBattle,
    from: null as number | null,
    still: null as number | null,
    broken: false,
    auto: false,
  };
  const events: FieldBattleReply["events"] = [];
  const film: FieldFrame[] = [];
  const play = (ticks: number) =>
    playField(state.battle, grid, context, ticks, ["defender"], (list) => {
      for (const event of list) events.push({ tick: state.battle.tick, event });
      film.push(shoot(state.battle));
      return undefined;
    });
  const reply = (since = 0): FieldBattleReply =>
    ({
      id: "b",
      mine: true,
      kind: "lair",
      side: "attacker",
      tick: state.battle.tick,
      tickSeconds: 60,
      nextTickAt: state.from === null ? null : new Date(state.from + (state.battle.tick + 1) * 60_000).toISOString(),
      now: new Date().toISOString(),
      auto: state.auto,
      view: structuredClone(viewField(state.battle, "attacker")),
      events: events.filter((e) => e.tick > since),
      film: since > 0 && state.battle.tick - since > 1 ? filmFor(film, state.battle, "attacker", since) : [],
      result: null,
    }) as unknown as FieldBattleReply;
  const catchUp = () => {
    if (state.broken) throw new TypeError("no connection");
    if (state.from !== null && state.still === null)
      play(Math.floor((Date.now() - state.from) / 60_000) - state.battle.tick);
  };
  const calls = { battle: 0 };
  const server: BattleServer = {
    async battle(_id, since) {
      calls.battle += 1;
      catchUp();
      return reply(since);
    },
    async begin(_id, { doctrine }) {
      state.battle.sides.attacker.doctrine = doctrine;
      state.from = Date.now() - 60_000;
      play(1);
      return reply();
    },
    async order(_id, order, since) {
      catchUp();
      const problem = giveOrder(state.battle, "attacker", order, context);
      if (problem) throw new ApiError(409, "refused", "ні", { problem });
      return reply(since);
    },
    async auto(_id, on, since) {
      state.auto = on;
      return reply(since);
    },
    async hurry(_id, ticks, since) {
      if (state.from !== null) state.from = Date.now() - (state.battle.tick + ticks) * 60_000;
      catchUp();
      return reply(since);
    },
    async pause(_id, on, since) {
      if (on) {
        catchUp();
        state.still = Date.now();
      } else if (state.from !== null && state.still !== null) {
        state.from += Date.now() - state.still;
        state.still = null;
      }
      return reply(since);
    },
  };
  return { state, server, reply, calls };
}

describe("a battle on the server, seen from the phone", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    vi.stubGlobal("document", {
      hidden: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const started = async () => {
    const at = box();
    const game = new RemoteFieldGame(map, scenario, context, at.reply(), at.server);
    game.open();
    game.start();
    await vi.advanceTimersByTimeAsync(10);
    return { ...at, game };
  };

  it("starts, then asks once after every tick", async () => {
    const { game, calls } = await started();
    expect(game.view).toMatchObject({ phase: "fight", tick: 1 });
    const ticks: number[] = [];
    game.onTick = (view) => ticks.push(view.tick);
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 1000);
    expect(ticks).toEqual([2, 3, 4, 5, 6]);
    expect(calls.battle).toBe(5);
    game.close();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(calls.battle).toBe(5);
  });

  it("stands still while the player thinks, takes orders meanwhile, and goes on from there", async () => {
    const { game, calls, state, server, reply } = await started();
    await vi.advanceTimersByTimeAsync(30_000);
    game.pace = 0;
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(game.view.tick).toBe(1);
    expect(calls.battle).toBe(0);
    const squad = game.view.squads.find((s) => s.side === "attacker")?.id as string;
    expect(game.order({ type: "hold", squads: [squad] })).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(state.battle.waiting).toHaveLength(1);
    game.pace = 1;
    await vi.advanceTimersByTimeAsync(60_500);
    expect(game.view.tick).toBe(2);
    // Whoever comes back to a battle that stands still finds it so.
    game.pace = 0;
    await vi.advanceTimersByTimeAsync(10);
    const later = new RemoteFieldGame(map, scenario, context, { ...reply(), paused: true }, server);
    later.open();
    expect(later).toMatchObject({ paused: true, pace: 0 });
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(later.view.tick).toBe(2);
  });

  it("goes faster when the player cannot wait", async () => {
    const { game, calls } = await started();
    const ticks: number[] = [];
    game.onTick = (view) => ticks.push(view.tick);
    game.pace = 2;
    await vi.advanceTimersByTimeAsync(3 * 30_000 + 100);
    expect(ticks).toEqual([2, 3, 4]);
    game.pace = 4;
    await vi.advanceTimersByTimeAsync(2 * 30_000 + 100);
    expect(ticks).toEqual([2, 3, 4, 6, 8]);
    // Back at its own pace it asks after whole ticks again.
    game.pace = 1;
    await vi.advanceTimersByTimeAsync(60_000 + 500);
    expect(ticks.at(-1)).toBe(9);
    expect(calls.battle).toBe(1);
    game.close();
  });

  it("shows an order at once and takes it back when the server refuses", async () => {
    const { game, state } = await started();
    const troubles: Array<string | null> = [];
    game.onTrouble = (text) => troubles.push(text);
    expect(game.order({ type: "hold", squads: ["a1"] })).toBeNull();
    expect(game.view.sides.attacker.points).toBe(9);
    expect(game.view.waiting).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10);
    expect(state.battle.waiting).toHaveLength(1);

    // On another device all the points have been spent meanwhile.
    state.battle.sides.attacker.points = 0;
    expect(game.order({ type: "hold", squads: ["a2"] })).toBeNull();
    await vi.advanceTimersByTimeAsync(10);
    expect(troubles).toContain("Бракує наказів, зачекай");
    expect(game.view.sides.attacker.points).toBe(0);
    // What is plainly impossible does not even leave the phone.
    expect(game.order({ type: "hold", squads: ["a3"] })).toBe("no-points");
    game.close();
  });

  it("goes on trying without a connection and then tells what was missed", async () => {
    const { game, state } = await started();
    const troubles: Array<string | null> = [];
    game.onTrouble = (text) => troubles.push(text);
    state.broken = true;
    await vi.advanceTimersByTimeAsync(40 * 60_000);
    expect(game.view.tick).toBe(1);
    expect(troubles.at(-1)).toMatch(/Немає зв'язку/);
    state.broken = false;
    const seconds: number[] = [];
    game.onTick = (_view, _events, s) => seconds.push(s);
    await vi.advanceTimersByTimeAsync(3000);
    expect(game.view.tick).toBeGreaterThan(40);
    expect(troubles.at(-1)).toBeNull();
    expect(game.missed.length).toBeGreaterThan(0);
    expect(seconds[0]).toBeLessThan(5);
    game.close();
  });

  it("shows what was missed tick by tick, the longer the absence the fewer of them", async () => {
    const { game, state } = await started();
    const shown: number[][] = [];
    const now: number[] = [];
    game.onReplay = () => {
      shown.push(game.replay.map((s) => s.view.tick));
      now.push(game.view.tick);
    };
    await vi.advanceTimersByTimeAsync(60_000 + 1000);
    expect(shown).toEqual([]);
    state.broken = true;
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    state.broken = false;
    await vi.advanceTimersByTimeAsync(61_000);
    const [few] = shown;
    expect(few?.[0]).toBe(3);
    expect(few?.at(-1)).toBe((now[0] ?? 0) - 1);
    state.broken = true;
    await vi.advanceTimersByTimeAsync(45 * 60_000);
    state.broken = false;
    await vi.advanceTimersByTimeAsync(61_000);
    const many = shown[1] ?? [];
    expect(many.length).toBeGreaterThan(10);
    expect(many.length).toBeLessThanOrEqual(33);
    expect(many.at(-1)).toBe((now[1] ?? 0) - 1);
    expect(game.replay.flatMap((s) => s.events).some((e) => e.type === "over")).toBe(false);
    game.close();
  });

  it("moves only the player's own squads before the battle", () => {
    const at = box();
    const game = new RemoteFieldGame(map, scenario, context, at.reply(), at.server);
    const zone = game.grid.map.zones.attacker;
    expect(game.place("d1", { x: zone.x, y: zone.y })).toBe(false);
    expect(game.place("a1", { x: zone.x + zone.w * 3, y: zone.y })).toBe(false);
    expect(game.place("a1", { x: zone.x, y: zone.y })).toBe(true);
  });
});

describe("choosing squads", () => {
  it("sends full squads first and never more fighters than there are", () => {
    const army = { kozak: 100, strilets: 10, nobody: 5 };
    const squads = strongest(army, troops);
    expect(squads[0]).toEqual({ troop: "kozak", count: 40 });
    expect(squads.filter((s) => s.troop === "kozak").map((s) => s.count)).toEqual([40, 40, 20]);
    expect(leftAtHome(army, squads)).toEqual({ kozak: 0, strilets: 0, nobody: 5 });
    expect(strongest({ kozak: 4000 }, troops)).toHaveLength(12);
  });

  it("fills squads with a name up with recruits first, and leaves out those who are away", () => {
    const band = (id: string, more: Partial<BandView> = {}): BandView => ({
      id,
      troop: "kozak",
      name: id,
      count: 30,
      battles: 2,
      wins: 1,
      kills: 9,
      scars: 0,
      traits: [],
      battleId: null,
      ...more,
    });
    const bands = [band("a"), band("b"), band("c", { battleId: "x" })];
    const army = { kozak: 25 };
    const squads = strongest(army, troops, bands);
    expect(squads).toEqual([
      { troop: "kozak", band: "a", count: 40 },
      { troop: "kozak", band: "b", count: 40 },
      { troop: "kozak", count: 5 },
    ]);
    expect(leftAtHome(army, squads, bands)).toEqual({ kozak: 0 });
    expect(leftAtHome(army, squads.slice(1), bands)).toEqual({ kozak: 10 });
  });
});
