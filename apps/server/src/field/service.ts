import { randomInt, randomUUID } from "node:crypto";
import {
  deploy,
  type FieldBattle,
  type FieldBattleReply,
  type FieldBattleSummary,
  type FieldBegin,
  type FieldContext,
  type FieldEvent,
  type FieldGrid,
  type FieldOrder,
  type FieldResult,
  type FieldSide,
  type FieldStart,
  fightersOf,
  forecast,
  formatOf,
  giveOrder,
  heardBy,
  otherSide,
  playField,
  prepareField,
  type Squad,
  scenarioMap,
  startScenario,
  strengthLeft,
  ticksDue,
  viewField,
  worthTelling,
} from "@atlas/battle/field";
import {
  type Army,
  addToArmy,
  comeHome,
  createRng,
  enemyOfWorth,
  type FieldScenario,
  seedFromString,
  takeFromArmy,
  troopWorth,
  type WalletChanges,
} from "@atlas/shared";
import { ArmyError } from "../army/errors";
import { gameSources } from "../army/forge";
import { type ArmyRow, lockArmy, saveArmy } from "../army/service";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";
import { loadFieldContent } from "./content";
import { FieldError } from "./errors";
import { carryNote, type NoteText, noteOf, saveNote } from "./notes";

interface LoggedEvent {
  tick: number;
  event: FieldEvent;
}

export interface FieldBattleRow {
  id: string;
  player_id: string;
  scenario: string;
  side: FieldSide;
  army: "own" | "scenario";
  sent: Army;
  status: "active" | "finished";
  state: FieldBattle;
  events: LoggedEvent[];
  auto: boolean;
  /** Null while the squads take places. */
  clock_from: Date | null;
  seen_at: Date;
  noted_at: Date | null;
  winner: FieldSide | "draw" | null;
  result: FieldResult | null;
  created_at: Date;
  finished_at: Date | null;
}

/** Blows are kept for so many ticks: enough to show the last moments, too many to keep for the whole battle. */
const BLOWS_KEPT = 4;
const MOST_SQUADS = 12;

const grids = new Map<string, FieldGrid>();
/** The field of a scenario. It never changes, so one is enough for every battle there. */
function gridOf(scenario: FieldScenario): FieldGrid {
  let grid = grids.get(scenario.id);
  if (!grid) {
    const map = loadFieldContent().maps.get(scenario.map);
    if (!map) throw new Error(`no field "${scenario.map}"`);
    grid = prepareField(scenarioMap(map, scenario));
    grids.set(scenario.id, grid);
  }
  return grid;
}

function scenarioOf(id: string): FieldScenario {
  const scenario = loadFieldContent().scenarios.get(id);
  if (!scenario) throw new FieldError("unknown_scenario", "Такої битви немає.");
  return scenario;
}

async function contextOf(db: Pool | PoolClient): Promise<FieldContext> {
  return { rules: loadFieldContent().rules, troops: (await gameSources(db)).troops };
}

const tickMs = (row: Pick<FieldBattleRow, "state">): number =>
  formatOf(loadFieldContent().rules, row.state.format).tickSeconds * 1000;

const botsOf = (row: Pick<FieldBattleRow, "side" | "auto">): FieldSide[] =>
  row.auto ? [otherSide(row.side), row.side] : [otherSide(row.side)];

/** Told after a battle has changed and is still going on: time to look ahead. The BullMQ queue plugs in here. */
export type FieldWatcher = (battleId: string) => void;
let watch: FieldWatcher = () => undefined;
export function setFieldWatcher(watcher: FieldWatcher): void {
  watch = watcher;
}

// ---------------------------------------------------------------------------------------------------
// The start

/** Squads of the player's own fighters for a scenario, led by its hero, against an enemy of the same size. */
function ownArmyScenario(
  scenario: FieldScenario,
  start: FieldStart,
  troops: FieldContext["troops"],
  seed: number,
): FieldScenario {
  const { campaign } = loadFieldContent();
  const mine = scenario.player;
  const foe = otherSide(mine);
  const hero = scenario[mine].squads.find((s) => s.hero)?.hero;
  // A hero leads a crowd, not a lone beast.
  const lead = Math.max(
    0,
    start.squads.findIndex((s) => (troops[s.troop]?.count ?? 0) > 5),
  );
  const spread = createRng(seed).int(-campaign.foeSpread, campaign.foeSpread);
  const worth = start.squads.reduce((sum, s) => {
    const troop = troops[s.troop];
    return troop ? sum + troopWorth(troop, s.count) : sum;
  }, 0);
  return {
    ...scenario,
    [mine]: {
      ...scenario[mine],
      squads: start.squads.map(({ troop, count }, i) => ({ troop, count, ...(hero && i === lead ? { hero } : {}) })),
    },
    [foe]: {
      ...scenario[foe],
      squads: enemyOfWorth(scenario[foe].squads, troops, (worth * scenario.foeShare * (100 + spread)) / 10_000),
    },
  };
}

/**
 * Calls the squads to the field. The battle itself starts with `beginFieldBattle`. With `army: "own"` the fighters leave home at once, so nobody fights in two battles; those
 * who live come back when it ends. The enemy is always led by the game.
 */
export async function startFieldBattle(pool: Pool, playerId: string, start: FieldStart): Promise<FieldBattleRow> {
  const { campaign } = loadFieldContent();
  const base = scenarioOf(start.scenario);
  const context = await contextOf(pool);
  const sent: Army = {};
  if (start.army === "own") {
    if (start.squads.length < campaign.squadsMin) {
      throw new FieldError("too_few_squads", `Потрібно щонайменше ${campaign.squadsMin} загони.`);
    }
    if (start.squads.length > MOST_SQUADS) throw new FieldError("bad_squad", `Не більше ${MOST_SQUADS} загонів.`);
    for (const { troop, count } of start.squads) {
      const kind = context.troops[troop];
      if (!kind || count > kind.count) throw new FieldError("bad_squad", "Такого загону не буває.");
      sent[troop] = (sent[troop] ?? 0) + count;
    }
  }
  const seed = randomInt(1, 2_147_483_647);
  const picked = start.army === "own" ? ownArmyScenario(base, start, context.troops, seed) : base;
  const scenario = { ...picked, format: start.format ?? base.format };

  const row = await withTransaction(pool, async (client) => {
    // One player's starts go one after another, so the limit of battles holds.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`field:${playerId}`]);
    const active = await client.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM field_battles WHERE player_id = $1 AND status = 'active'",
      [playerId],
    );
    if ((active.rows[0]?.n ?? 0) >= campaign.parallel) {
      throw new FieldError("too_many_battles", `Ти вже ведеш ${campaign.parallel} битви. Спершу заверши одну.`);
    }
    if (start.army === "own") {
      let own: ArmyRow;
      try {
        own = await lockArmy(client, playerId);
      } catch (error) {
        if (error instanceof ArmyError) throw new FieldError("no_nation", error.message);
        throw error;
      }
      const left = takeFromArmy(own.army, sent);
      if (!left) throw new FieldError("not_enough_fighters", "Удома немає стільки бійців.");
      await saveArmy(client, playerId, left);
    }

    const id = randomUUID();
    const map = loadFieldContent().maps.get(scenario.map);
    if (!map) throw new Error(`no field "${scenario.map}"`);
    const { battle } = startScenario(map, scenario, context, id, seed);
    const { rows } = await client.query<FieldBattleRow>(
      `INSERT INTO field_battles (id, player_id, scenario, side, army, sent, state)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [id, playerId, scenario.id, scenario.player, start.army, JSON.stringify(sent), JSON.stringify(battle)],
    );
    return rows[0] as FieldBattleRow;
  });
  return row;
}

/** The squads stand where the player wants them, the first tick is played, and the clock starts. */
export async function beginFieldBattle(
  pool: Pool,
  playerId: string,
  battleId: string,
  { doctrine, places }: FieldBegin,
  now = gameNow(),
): Promise<FieldBattleRow> {
  return withBattle(pool, battleId, playerId, now, (row, context) => {
    // A second tap on the button changes nothing.
    if (row.status === "finished" || row.state.phase !== "deploy") return;
    const grid = gridOf(scenarioOf(row.scenario));
    for (const { squad, x, y, dir } of places) {
      // Places outside the zone are ignored: the squad stays where the line-up has put it.
      if (row.state.squads.some((s) => s.id === squad && s.side === row.side)) {
        deploy(row.state, grid, squad, { x, y }, dir);
      }
    }
    setDoctrine(row.state, row.side, doctrine);
    row.clock_from = new Date(now - tickMs(row));
    const played = playTicks(row, 1, context);
    row.state = played.state;
    row.events = played.events;
  });
}

function setDoctrine(battle: FieldBattle, side: FieldSide, doctrine: FieldBegin["doctrine"]): void {
  battle.sides[side].doctrine = doctrine;
  const stance = doctrine === "aggressive" || doctrine === "focus-strongest" ? "attack" : "defend";
  for (const s of battle.squads) if (s.side === side) s.stance = stance;
}

// ---------------------------------------------------------------------------------------------------
// The clock

/** Plays `ticks` ticks on a copy. Returns the new state and the log of events. */
function playTicks(
  row: FieldBattleRow,
  ticks: number,
  context: FieldContext,
): { state: FieldBattle; events: LoggedEvent[]; fresh: LoggedEvent[] } {
  const state = structuredClone(row.state);
  const fresh: LoggedEvent[] = [];
  playField(state, gridOf(scenarioOf(row.scenario)), context, ticks, botsOf(row), (events) => {
    for (const event of heardBy(state, row.side, events)) fresh.push({ tick: state.tick, event });
    return undefined;
  });
  const isBlow = (e: FieldEvent) => e.type === "hit" || e.type === "clash";
  const events = [...row.events, ...fresh].filter((e) => !isBlow(e.event) || e.tick > state.tick - BLOWS_KEPT);
  return { state, events, fresh };
}

/** Locks a battle, plays the ticks it has missed, lets `change` do its work and saves the result. */
async function withBattle(
  pool: Pool,
  battleId: string,
  playerId: string | null,
  now: number,
  change: (row: FieldBattleRow, context: FieldContext) => void = () => undefined,
): Promise<FieldBattleRow> {
  const notes: NoteText[] = [];
  let changed = false;
  const row = await withTransaction(pool, async (client) => {
    const { rows } = await client.query<FieldBattleRow>("SELECT * FROM field_battles WHERE id = $1 FOR UPDATE", [
      battleId,
    ]);
    const row = rows[0];
    if (!row || (playerId !== null && row.player_id !== playerId)) {
      throw new FieldError("not_found", "Такої битви немає.");
    }
    if (row.status === "finished") {
      change(row, { rules: loadFieldContent().rules, troops: {} });
      return row;
    }
    const context = await contextOf(client);
    const before = JSON.stringify([row.state.tick, row.auto]);
    const due = row.clock_from ? ticksDue(row.state, row.clock_from.getTime(), now, tickMs(row) / 1000) : 0;
    let fresh: LoggedEvent[] = [];
    if (due > 0) {
      const played = playTicks(row, due, context);
      row.state = played.state;
      row.events = played.events;
      fresh = played.fresh;
    }
    const waiting = row.state.waiting.length;
    if (row.state.phase !== "over") {
      change(row, context);
      if ((row.state.phase as FieldBattle["phase"]) === "over") fresh.push(...row.events.slice(-1));
    }
    if (playerId !== null) row.seen_at = new Date();
    changed = before !== JSON.stringify([row.state.tick, row.auto]) || waiting !== row.state.waiting.length;

    const note = noteFor(row, fresh, playerId !== null);
    if (note) {
      notes.push(note);
      await saveNote(client, row.player_id, row.id, note);
      row.noted_at = new Date();
    }
    if (row.state.phase === "over") await finish(client, row, context);
    await client.query(
      `UPDATE field_battles SET state = $2, events = $3, auto = $4, seen_at = $5, noted_at = $6, status = $7,
         winner = $8, result = $9, clock_from = $10, finished_at = CASE WHEN $7 = 'finished' THEN now() ELSE NULL END
       WHERE id = $1`,
      [
        row.id,
        JSON.stringify(row.state),
        JSON.stringify(row.events),
        row.auto,
        row.seen_at,
        row.noted_at,
        row.status,
        row.winner,
        row.result === null ? null : JSON.stringify(row.result),
        row.clock_from,
      ],
    );
    return row;
  });
  for (const note of notes) carryNote(row.player_id, { ...note, ref: row.id });
  if (changed && row.status === "active") watch(row.id);
  return row;
}

/** At most one note at a time, none while the player looks at the battle, and not too often. */
function noteFor(row: FieldBattleRow, fresh: readonly LoggedEvent[], looking: boolean): NoteText | null {
  const { notify } = loadFieldContent().campaign;
  if (looking || Date.now() - row.seen_at.getTime() < notify.quietSeconds * 1000) return null;
  const event = worthTelling(
    row.state,
    row.side,
    fresh.map((f) => f.event),
  );
  if (!event) return null;
  const lately = row.noted_at !== null && Date.now() - row.noted_at.getTime() < notify.gapMinutes * 60_000;
  if (lately && event.type !== "over") return null;
  return noteOf(event, { name: scenarioOf(row.scenario).name, side: row.side, squads: row.state.squads });
}

/**
 * When the battle needs a look without anybody asking (milliseconds of game time): something the player should
 * hear about, or the end. Null when the battle is over.
 */
export async function nextLook(pool: Pool, battleId: string): Promise<{ at: number; tick: number } | null> {
  const { rows } = await pool.query<FieldBattleRow>("SELECT * FROM field_battles WHERE id = $1 AND status = 'active'", [
    battleId,
  ]);
  const row = rows[0];
  if (!row?.clock_from) return null;
  const length = tickMs(row);
  // Notes that would not be sent anyway are not worth a timer: a quick battle is only told about at its end.
  const { quietSeconds, gapMinutes } = loadFieldContent().campaign.notify;
  const quiet = Math.max(
    row.seen_at.getTime() + quietSeconds * 1000,
    row.noted_at ? row.noted_at.getTime() + gapMinutes * 60_000 : 0,
  );
  const wait = Math.max(0, quiet - Date.now());
  const from = row.state.tick + Math.ceil(wait / length);
  const seen = forecast(
    row.state,
    gridOf(scenarioOf(row.scenario)),
    await contextOf(pool),
    row.side,
    botsOf(row),
    from,
  );
  if (!seen) return null;
  const tick = row.state.tick + seen.ticks;
  return { at: row.clock_from.getTime() + tick * length, tick };
}

// ---------------------------------------------------------------------------------------------------
// The end

const alive = (squads: readonly Squad[], context: FieldContext): Army => {
  const army: Army = {};
  for (const s of squads) {
    const troop = context.troops[s.troop];
    if (troop && s.status !== "dead") army[s.troop] = (army[s.troop] ?? 0) + fightersOf(s, troop);
  }
  return army;
};

/** Fighters come home; a victory brings loot, beaten enemies who join, and now and then a card. */
async function finish(client: PoolClient, row: FieldBattleRow, context: FieldContext): Promise<void> {
  row.status = "finished";
  row.winner = row.state.winner;
  row.result = { home: {}, lost: {}, joined: {}, loot: {}, card: null };
  if (row.army !== "own") return;
  const { campaign } = loadFieldContent();
  const mine = row.state.squads.filter((s) => s.side === row.side);
  const { home, lost } = comeHome(row.sent, alive(mine, context), campaign.returnShare);
  row.result = { ...row.result, home, lost };
  const player = await lockArmy(client, row.player_id);
  let back = home;
  if (row.winner === row.side) {
    const rng = createRng(seedFromString(`spoils:${row.id}`));
    const foes = row.state.squads.filter((s) => s.side !== row.side);
    const beaten = foes[rng.int(0, Math.max(0, foes.length - 1))];
    const troop = beaten && context.troops[beaten.troop];
    if (beaten && troop) {
      const came = Math.ceil(beaten.maxHp / (troop.hp * 100));
      const joined = Math.floor((came * campaign.joinShare) / 100);
      if (joined > 0) row.result.joined = { [beaten.troop]: joined };
    }
    back = addToArmy(home, row.result.joined);

    const loot = campaign.rewards[row.state.format] as WalletChanges;
    if (Object.values(loot).some((n) => (n ?? 0) > 0)) {
      await changeWalletInTransaction(client, row.player_id, loot, {
        reason: "battle_loot",
        ref: `field:${row.id}`,
        idempotencyKey: `field:${row.id}`,
      });
      row.result.loot = loot;
    }

    const hidden = (await gameSources(client)).dwellings.filter(
      (d) => d.needsCard && d.nation === player.nation && !player.cards.includes(d.id),
    );
    if (hidden.length > 0 && rng.int(1, 100) <= campaign.cardChance) {
      const card = (hidden[rng.int(0, hidden.length - 1)] as (typeof hidden)[number]).id;
      row.result.card = card;
      await client.query("UPDATE army_players SET cards = $2 WHERE player_id = $1", [
        row.player_id,
        JSON.stringify([...player.cards, card]),
      ]);
    }
  }
  await saveArmy(client, row.player_id, addToArmy(player.army, back));
}

// ---------------------------------------------------------------------------------------------------
// What the player does

/** Plays missed ticks (from a timer) and tells the player what they have missed. */
export async function refreshFieldBattle(pool: Pool, battleId: string, now = gameNow()): Promise<FieldBattleRow> {
  return withBattle(pool, battleId, null, now);
}

export async function lookAtFieldBattle(
  pool: Pool,
  playerId: string,
  battleId: string,
  now = gameNow(),
): Promise<FieldBattleRow> {
  return withBattle(pool, battleId, playerId, now);
}

const over = () => new FieldError("finished", "Битва вже скінчилася.");

/** An order costs command points and takes effect at the start of the next tick. */
export async function orderFieldBattle(
  pool: Pool,
  playerId: string,
  battleId: string,
  order: FieldOrder,
  now = gameNow(),
): Promise<FieldBattleRow> {
  let refused: FieldError | null = null;
  const row = await withBattle(pool, battleId, playerId, now, (row, context) => {
    if (row.status === "finished") throw over();
    const problem = giveOrder(row.state, row.side, order, context);
    // Not thrown here: the ticks that have just been played must be saved anyway.
    if (problem) refused = new FieldError("refused", "Цей наказ зараз не віддати.", problem);
  });
  if (refused) throw refused;
  // The missed ticks may have ended the battle before the order came.
  if (row.status === "finished") throw over();
  return row;
}

/** Hands the player's side over to the game's commander, or takes it back. */
export async function setFieldAuto(
  pool: Pool,
  playerId: string,
  battleId: string,
  auto: boolean,
  now = gameNow(),
): Promise<FieldBattleRow> {
  return withBattle(pool, battleId, playerId, now, (row) => {
    if (row.status === "finished") throw over();
    row.auto = auto;
  });
}

/** Gives the field up: a defeat, but those who still live come home. */
export async function leaveFieldBattle(
  pool: Pool,
  playerId: string,
  battleId: string,
  now = gameNow(),
): Promise<FieldBattleRow> {
  return withBattle(pool, battleId, playerId, now, (row) => {
    if (row.status === "finished") return;
    const winner = otherSide(row.side);
    row.state.phase = "over";
    row.state.winner = winner;
    row.events.push({ tick: row.state.tick, event: { type: "over", winner } });
  });
}

/** Battles that still go on, then the latest finished ones. Missed ticks are played first. */
export async function listFieldBattles(
  pool: Pool,
  playerId: string,
  now = gameNow(),
  finished = 8,
): Promise<FieldBattleRow[]> {
  const active = await pool.query<{ id: string }>(
    "SELECT id FROM field_battles WHERE player_id = $1 AND status = 'active'",
    [playerId],
  );
  // The list shows how every battle goes, so opening it counts as a look.
  for (const { id } of active.rows) await lookAtFieldBattle(pool, playerId, id, now);
  const { rows } = await pool.query<FieldBattleRow>(
    `(SELECT * FROM field_battles WHERE player_id = $1 AND status = 'active')
     UNION ALL
     (SELECT * FROM field_battles WHERE player_id = $1 AND status = 'finished' ORDER BY finished_at DESC LIMIT $2)`,
    [playerId, finished],
  );
  return rows.sort(
    (a, b) =>
      Number(a.status === "finished") - Number(b.status === "finished") ||
      b.created_at.getTime() - a.created_at.getTime(),
  );
}

// ---------------------------------------------------------------------------------------------------
// What the player sees

export function summaryOf(row: FieldBattleRow): FieldBattleSummary {
  const { state, side } = row;
  const length = tickMs(row);
  return {
    id: row.id,
    scenario: row.scenario,
    side,
    army: row.army,
    format: state.format,
    status: row.status,
    tick: state.tick,
    tickSeconds: length / 1000,
    nextTickAt:
      row.status === "active" && row.clock_from
        ? new Date(row.clock_from.getTime() + (state.tick + 1) * length).toISOString()
        : null,
    winner: row.winner,
    points: state.sides[side].points,
    own: Math.round(strengthLeft(state, side) / 10),
    foe: Math.round(strengthLeft(state, otherSide(side)) / 10),
    createdAt: row.created_at.toISOString(),
  };
}

/** The battle for its player: no random generator, no enemy plans. Events after the tick `since`. */
export function replyOf(row: FieldBattleRow, since = 0, now = gameNow()): FieldBattleReply {
  return {
    ...summaryOf(row),
    now: new Date(now).toISOString(),
    auto: row.auto,
    view: viewField(row.state, row.side),
    events: row.events.filter((e) => e.tick > since),
    result: row.result,
  };
}
