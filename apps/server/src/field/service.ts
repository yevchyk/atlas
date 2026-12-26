import {
  deploy,
  type FieldBattle,
  type FieldBattleKind,
  type FieldBattleReply,
  type FieldBattleSummary,
  type FieldBegin,
  type FieldContext,
  type FieldEvent,
  type FieldFrame,
  type FieldGrid,
  type FieldOrder,
  type FieldResult,
  type FieldSide,
  type FieldStageReply,
  fightersOf,
  filmFor,
  forecast,
  formatOf,
  giveOrder,
  heardBy,
  otherSide,
  playField,
  type Squad,
  setDoctrine,
  shoot,
  stageOf,
  strengthLeft,
  ticksDue,
  viewField,
  visited,
  worthTelling,
} from "@atlas/battle/field";
import {
  type Army,
  addToArmy,
  afterBattle,
  beastLevel,
  boldLoot,
  boldWorth,
  comeHome,
  createRng,
  goldenChance,
  isKnown,
  lairLevel,
  lairLoot,
  nextBattle,
  type PlayerNation,
  type Rng,
  seedFromString,
  squadsWorth,
  stakedLoot,
  stakeOf,
  takeFromArmy,
  type WalletChanges,
} from "@atlas/shared";
import { releaseBands, settleBands } from "../army/bands";
import { readHouses } from "../army/estate";
import { gameSources } from "../army/forge";
import { learnHouse } from "../army/houses";
import { releaseLeader } from "../army/leaders";
import { type ArmyRow, battlesFought, countDrill, drillsPaid, lockArmy, saveArmy } from "../army/service";
import { applySiegeLoss } from "../castle/buildings";
import { rescuedAt } from "../castle/healing";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";
import { FORGOTTEN } from "../location/forget";
import { addPlayerXp } from "../player/levels";
import { loadGuards } from "../world/guards-config";
import { clearObject } from "../world/lairs";
import { loadFieldContent } from "./content";
import { FieldError } from "./errors";
import { breakFort } from "./fort";
import { settleGuard } from "./guards";
import { carryNote, type NoteText, noteOf, saveNote } from "./notes";
import { duelScore } from "./score";
import { gridOf, mapOf, type StageRow, scenarioOf } from "./stage";
import { contextOf, lockArmies, nationNames } from "./start";

interface LoggedEvent {
  tick: number;
  event: FieldEvent;
}

export interface FieldBattleRow extends StageRow {
  player_id: string;
  kind: FieldBattleKind;
  /** The lair, the castle or the sight that is attacked, or the castle beside which friends meet. */
  target: string | null;
  /** Who leads the player's side: `captain` or a hero card. */
  leader: string | null;
  /** What was staked on a ready battle. */
  stake: string | null;
  side: FieldSide;
  army: "own" | "scenario";
  sent: Army;
  /** The owner of that castle, their fighters in it (none in a friendly battle), and what it has been for them. */
  owner_id: string | null;
  owner_sent: Army | null;
  owner_result: FieldResult | null;
  status: "active" | "finished";
  state: FieldBattle;
  events: LoggedEvent[];
  film: FieldFrame[];
  auto: boolean;
  /** Null while the squads take places. */
  clock_from: Date | null;
  /** The battle stands still since then. */
  paused_at: Date | null;
  seen_at: Date;
  noted_at: Date | null;
  winner: FieldSide | "draw" | null;
  result: FieldResult | null;
  created_at: Date;
  finished_at: Date | null;
}

/** Blows are kept for so many ticks: enough to show the last moments, too many to keep for the whole battle. */
const BLOWS_KEPT = 4;
/** So many ticks can be shown again: five hours of a long battle, ten minutes of a quick one. */
const FRAMES_KEPT = 60;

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

/** The squads stand where the player wants them, the first tick is played, and the clock starts. */
export async function beginFieldBattle(
  pool: Pool,
  playerId: string,
  battleId: string,
  { doctrine, places }: FieldBegin,
  now = gameNow(),
): Promise<FieldBattleRow> {
  return withBattle(pool, battleId, playerId, now, (row, context, grid) => {
    // A second tap on the button changes nothing.
    if (row.status === "finished" || row.state.phase !== "deploy") return;
    for (const { squad, x, y, dir } of places) {
      // Places outside the zone are ignored: the squad stays where the line-up has put it.
      if (row.state.squads.some((s) => s.id === squad && s.side === row.side)) {
        deploy(row.state, grid, squad, { x, y }, dir);
      }
    }
    setDoctrine(row.state, row.side, doctrine);
    row.clock_from = new Date(now - tickMs(row));
    const played = playTicks(row, 1, context, grid);
    row.state = played.state;
    row.events = played.events;
    row.film = played.film;
  });
}

// ---------------------------------------------------------------------------------------------------
// The clock

/** Plays `ticks` ticks on a copy. Returns the new state and the log of events. */
function playTicks(
  row: FieldBattleRow,
  ticks: number,
  context: FieldContext,
  grid: FieldGrid,
): { state: FieldBattle; events: LoggedEvent[]; film: FieldFrame[]; fresh: LoggedEvent[] } {
  const state = structuredClone(row.state);
  const fresh: LoggedEvent[] = [];
  const film = [...row.film];
  playField(state, grid, context, ticks, botsOf(row), (events) => {
    for (const event of heardBy(state, row.side, events)) fresh.push({ tick: state.tick, event });
    film.push(shoot(state));
    return undefined;
  });
  const isBlow = (e: FieldEvent) => e.type === "hit" || e.type === "clash";
  const events = [...row.events, ...fresh].filter((e) => !isBlow(e.event) || e.tick > state.tick - BLOWS_KEPT);
  return { state, events, film: film.slice(-FRAMES_KEPT), fresh };
}

/** Locks a battle, plays the ticks it has missed, lets `change` do its work and saves the result. */
async function withBattle(
  pool: Pool,
  battleId: string,
  playerId: string | null,
  now: number,
  change: (row: FieldBattleRow, context: FieldContext, grid: FieldGrid) => void = () => undefined,
  /** So many ticks come ahead of their time, where nobody else waits for them. */
  hurry = 0,
): Promise<FieldBattleRow> {
  const notes: Array<{ to: string; note: NoteText }> = [];
  let changed = false;
  const row = await withTransaction(pool, async (client) => {
    const { rows } = await client.query<FieldBattleRow>("SELECT * FROM field_battles WHERE id = $1 FOR UPDATE", [
      battleId,
    ]);
    const row = rows[0];
    if (!row || (playerId !== null && row.player_id !== playerId)) {
      throw new FieldError("not_found", "Такої битви немає.");
    }
    const grid = await gridOf(client, row);
    if (row.status === "finished") {
      change(row, { rules: loadFieldContent().rules, troops: {} }, grid);
      return row;
    }
    const context = await contextOf(client);
    // A besieger who does not begin holds the castle's owner up, so the battle begins without them.
    const begins = lineUpEnds(row);
    if (begins !== null && now >= begins) row.clock_from = new Date(begins);
    // Nobody holds an army on the field for ever.
    if (row.paused_at && now >= pauseEnds(row.paused_at)) goOn(row, pauseEnds(row.paused_at));
    if (hurry > 0 && row.clock_from && row.kind !== "siege") {
      goOn(row, now);
      const from = now - (row.state.tick + hurry) * tickMs(row);
      row.clock_from = new Date(Math.min(row.clock_from.getTime(), from));
    }
    const before = JSON.stringify([row.state.tick, row.auto, row.paused_at]);
    const clock = row.paused_at ? Math.min(now, row.paused_at.getTime()) : now;
    const due = row.clock_from ? ticksDue(row.state, row.clock_from.getTime(), clock, tickMs(row) / 1000) : 0;
    let fresh: LoggedEvent[] = [];
    if (due > 0) {
      const played = playTicks(row, due, context, grid);
      row.state = played.state;
      row.events = played.events;
      row.film = played.film;
      fresh = played.fresh;
    }
    const waiting = row.state.waiting.length;
    if (row.state.phase !== "over") {
      change(row, context, grid);
      if ((row.state.phase as FieldBattle["phase"]) === "over") fresh.push(...row.events.slice(-1));
    }
    if (playerId !== null) row.seen_at = new Date();
    changed =
      before !== JSON.stringify([row.state.tick, row.auto, row.paused_at]) || waiting !== row.state.waiting.length;

    const note = noteFor(row, fresh, playerId !== null);
    if (note) {
      notes.push({ to: row.player_id, note });
      await saveNote(client, row.player_id, row.id, note);
      row.noted_at = new Date();
    }
    if (row.state.phase === "over") {
      await finish(client, row, context);
      const news = row.owner_id !== null && (await ownerNote(client, row));
      if (row.owner_id !== null && news) {
        notes.push({ to: row.owner_id, note: news });
        await saveNote(client, row.owner_id, row.id, news);
      }
    }
    await client.query(
      `UPDATE field_battles SET state = $2, events = $3, auto = $4, seen_at = $5, noted_at = $6, status = $7,
         winner = $8, result = $9, clock_from = $10, owner_result = $11, film = $12, paused_at = $13, finished_at = CASE WHEN $7 = 'finished' THEN now() ELSE NULL END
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
        row.owner_result === null ? null : JSON.stringify(row.owner_result),
        JSON.stringify(row.film),
        row.paused_at,
      ],
    );
    return row;
  });
  for (const { to, note } of notes) carryNote(to, { ...note, ref: row.id });
  if (changed && row.status === "active") watch(row.id);
  return row;
}

const pauseEnds = (from: Date): number => from.getTime() + loadFieldContent().campaign.pauseHours * 3_600_000;

/** The battle goes on at `at`, as if the time it stood still had not been. */
function goOn(row: FieldBattleRow, at: number): void {
  if (!row.paused_at || !row.clock_from) return;
  row.clock_from = new Date(row.clock_from.getTime() + Math.max(0, at - row.paused_at.getTime()));
  row.paused_at = null;
}

/** When a siege begins without its besieger's word (milliseconds); null when there is nothing to wait for. */
function lineUpEnds(row: FieldBattleRow): number | null {
  if (row.kind !== "siege" || row.clock_from !== null || row.status !== "active") return null;
  return row.created_at.getTime() + loadFieldContent().fort.siege.deployMinutes * 60_000;
}

/** At most one note at a time, not too often and not right after a look. The end is told in any case. */
function noteFor(row: FieldBattleRow, fresh: readonly LoggedEvent[], looking: boolean): NoteText | null {
  const { notify } = loadFieldContent().campaign;
  if (looking) return null;
  const event = worthTelling(
    row.state,
    row.side,
    fresh.map((f) => f.event),
  );
  if (!event) return null;
  if (event.type !== "over") {
    if (Date.now() - row.seen_at.getTime() < notify.quietSeconds * 1000) return null;
    if (row.noted_at !== null && Date.now() - row.noted_at.getTime() < notify.gapMinutes * 60_000) return null;
  }
  return noteOf(event, { name: plainName(row), side: row.side, squads: row.state.squads });
}

/**
 * A battle as notes and old bands call it. The street of a lair and the name of a sight stay on their field: a note
 * lies on a locked screen for everybody to read, and both are kept for long.
 */
function plainName(row: FieldBattleRow): string {
  const scenario = scenarioOf(row);
  return row.kind === "lair" || row.kind === "guard" ? scenario[otherSide(row.side)].name : scenario.name;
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
  if (!row) return null;
  const begins = lineUpEnds(row);
  if (begins !== null) return { at: begins, tick: 0 };
  if (!row.clock_from) return null;
  if (row.paused_at) return { at: pauseEnds(row.paused_at), tick: row.state.tick };
  const length = tickMs(row);
  // Notes that would not be sent anyway are not worth a timer: a quick battle is only told about at its end.
  const { quietSeconds, gapMinutes } = loadFieldContent().campaign.notify;
  const quiet = Math.max(
    row.seen_at.getTime() + quietSeconds * 1000,
    row.noted_at ? row.noted_at.getTime() + gapMinutes * 60_000 : 0,
  );
  const wait = Math.max(0, quiet - Date.now());
  const from = row.state.tick + Math.ceil(wait / length);
  const [grid, context] = [await gridOf(pool, row), await contextOf(pool)];
  const seen = forecast(row.state, grid, context, row.side, botsOf(row), from);
  if (!seen) return null;
  const tick = row.state.tick + seen.ticks;
  return { at: row.clock_from.getTime() + tick * length, tick };
}

// ---------------------------------------------------------------------------------------------------
// The end

/** Fighters who live; helpers of this one battle belong to nobody and go their own way. */
const alive = (squads: readonly Squad[], context: FieldContext): Army => {
  const army: Army = {};
  for (const s of squads) {
    const troop = context.troops[s.troop];
    if (troop && !s.temporary && s.status !== "dead") army[s.troop] = (army[s.troop] ?? 0) + fightersOf(s, troop);
  }
  return army;
};

const addUp = (a: WalletChanges, b: WalletChanges): WalletChanges => {
  const sum = { ...a };
  for (const [resource, n] of Object.entries(b) as Array<[keyof WalletChanges, number]>) {
    sum[resource] = (sum[resource] ?? 0) + n;
  }
  return sum;
};

/** What a victory brings and teaches: a lair keeps its own treasure, a scenario pays by its length. */
async function prizeOf(client: PoolClient, row: FieldBattleRow): Promise<{ loot: WalletChanges; xp: number }> {
  const { campaign } = loadFieldContent();
  const { format } = row.state;
  if (row.kind !== "lair") {
    const loot = stakedLoot(campaign.rewards[format] ?? {}, stakeOf(campaign, row.stake));
    return { loot, xp: campaign.leaders.xp[format] };
  }
  const level = await lairLevelOf(client, row);
  return { loot: lairLoot({ id: row.target ?? "", level }, campaign.lair), xp: lairLevel(campaign.lair, level).xp };
}

/** How great the lair is that this battle is for; 0 when it is for something else. */
async function lairLevelOf(client: PoolClient, row: FieldBattleRow): Promise<number> {
  if (row.kind !== "lair") return 0;
  const { rows } = await client.query<{ level: number }>("SELECT level FROM world_objects WHERE id = $1", [row.target]);
  return rows[0]?.level ?? 1;
}

/** The beast of the day follows whoever beats it, unless they have one like it already. */
async function tamed(client: PoolClient, row: FieldBattleRow, player: ArmyRow): Promise<Army | null> {
  const { lair } = loadFieldContent().campaign;
  if ((await lairLevelOf(client, row)) < beastLevel(lair)) return null;
  const scenario = scenarioOf(row);
  const great = scenario[otherSide(scenario.player)].squads[0]?.troop;
  const beast = lair.beast.troops.find((b) => b.troop === great);
  if (!beast || player.army[beast.troop] || row.sent[beast.troop]) return null;
  return { [beast.troop]: beast.joins };
}

/**
 * A practice battle can be fought at home as often as the player likes, and nobody falls in a friendly one, so only
 * the first few of a day pay. Everything that is found outside always does. The army of the player must be locked.
 */
async function paysToday(client: PoolClient, row: FieldBattleRow, player: ArmyRow, now: number): Promise<boolean> {
  if (row.kind !== "scenario" && row.kind !== "duel" && row.kind !== "guard") return true;
  if (drillsPaid(player, now) >= loadFieldContent().campaign.paidDrillsPerDay) return false;
  await countDrill(client, player, now);
  return true;
}

/** What this battle has taught, the player and the leader alike. */
function lessonOf(row: FieldBattleRow, paid: boolean, full: number): number {
  const { xpLost } = loadFieldContent().campaign.leaders;
  return row.winner === row.side && paid ? full : Math.round((full * xpLost) / 100);
}

/**
 * The leader goes home wiser; a leader whose squad was routed is out for a while. Not after a drill or a friendly
 * battle, and not after one of the first battles: whoever has just lost wants to try again at once, and not alone.
 */
async function dismissLeader(
  client: PoolClient,
  row: FieldBattleRow,
  result: FieldResult,
  xp: number,
  novice = false,
): Promise<void> {
  if (!row.leader) return;
  const led = row.state.squads.find((s) => s.side === row.side && s.hero?.id === row.leader);
  const hard = !novice && (row.kind === "lair" || row.kind === "siege");
  const lesson = { routed: hard && led?.status !== "line", xp };
  const grown = await releaseLeader(client, row.player_id, row.leader, lesson);
  result.leader = {
    name: led?.hero?.name ?? "Герой",
    xp: lesson.xp,
    out: lesson.routed,
    ...(grown ? { grown } : {}),
  };
}

/**
 * After a siege: the garrison goes back home, what has fallen in the fort stays broken, and a castle that is
 * taken pays for it (plunder, damaged buildings, a shield). Returns what the besieger carries away.
 */
async function endSiege(client: PoolClient, row: FieldBattleRow, context: FieldContext): Promise<WalletChanges> {
  const castleId = row.target;
  if (row.owner_id === null || castleId === null) return {};
  const { returnShare } = loadFieldContent().campaign;
  const own = row.state.squads.filter((s) => s.side !== row.side);
  const { home, lost } = comeHome(row.owner_sent ?? {}, alive(own, context), returnShare, context.troops);
  if (Object.keys(home).length > 0) {
    const { army } = await lockArmy(client, row.owner_id);
    await saveArmy(client, row.owner_id, addToArmy(army, home), { ended: row.id });
  }
  const standing = row.state.structures.map((t) => t.hp > 0 && !t.spent);
  await breakFort(client, castleId, standing);
  row.owner_result = { home, lost, joined: {}, loot: {}, card: null, broken: standing.filter((ok) => !ok).length };
  if (row.winner !== row.side) return {};
  const loss = await applySiegeLoss(client, castleId, row.player_id, row.id);
  row.owner_result.taken = loss?.plunder ?? {};
  return loss?.plunder ?? {};
}

/** A friendly battle is over: everybody gets up and goes home as they came. A victory pays a little. */
async function endFriendly(
  client: PoolClient,
  row: FieldBattleRow,
  player: ArmyRow,
  rules: { win: WalletChanges; xp: number },
  now: number,
): Promise<FieldResult> {
  const won = row.winner === row.side;
  const paid = !won || (await paysToday(client, row, player, now));
  const xp = lessonOf(row, paid, rules.xp);
  const loot = won && paid ? rules.win : {};
  const result: FieldResult = { home: row.sent, lost: {}, joined: {}, loot, card: null };
  if (!paid) result.unpaid = true;
  await dismissLeader(client, row, result, xp);
  await addPlayerXp(client, row.player_id, xp);
  const inBands = await releaseBands(client, row.player_id, row.id);
  const home = addToArmy(player.army, takeFromArmy(row.sent, inBands) ?? {});
  await saveArmy(client, row.player_id, home, { ended: row.id });
  if (Object.values(loot).some((n) => n > 0)) {
    await changeWalletInTransaction(client, row.player_id, loot, {
      reason: "battle_loot",
      ref: `field:${row.id}`,
      idempotencyKey: `field:${row.id}`,
    });
  }
  row.result = result;
  return result;
}

/** Both players of «Герць» hear the score. */
async function endDuel(client: PoolClient, row: FieldBattleRow, now: number): Promise<void> {
  const player = await lockArmy(client, row.player_id);
  const result = await endFriendly(client, row, player, loadFieldContent().duel, now);
  if (row.owner_id === null) return;
  const { rows } = await client.query<{ id: string; name: string; castle: string | null }>(
    "SELECT p.id, p.name, c.id AS castle FROM players p LEFT JOIN castles c ON c.owner_id = p.id WHERE p.id = ANY($1::uuid[])",
    [[row.player_id, row.owner_id]],
  );
  const about = (id: string) => {
    const [other, own] = [rows.find((r) => r.id === id), rows.find((r) => r.id !== id)];
    return { rival: other?.name ?? "", castle: other?.castle ?? null, home: own?.castle ?? null };
  };
  // This battle is not written down as finished yet.
  const before = await duelScore(client, row.player_id, row.owner_id);
  const own = before.own + (row.winner === row.side ? 1 : 0);
  const foe = before.foe + (row.winner === otherSide(row.side) ? 1 : 0);
  result.duel = { ...about(row.owner_id), own, foe };
  row.owner_result = {
    ...{ home: {}, lost: {}, joined: {}, loot: {}, card: null },
    duel: { ...about(row.player_id), own: foe, foe: own },
  };
}

/** «Варта»: nobody falls, but somebody else may stand at the sight now. */
async function endGuard(client: PoolClient, row: FieldBattleRow, now: number): Promise<void> {
  const player = await lockArmy(client, row.player_id);
  const { win, xp } = loadGuards().rules;
  const result = await endFriendly(client, row, player, { win, xp: xp.win }, now);
  const foe = otherSide(row.side);
  const fight = {
    own: player.nation,
    met: row.state.squads.find((s) => s.side === foe)?.troop ?? "",
    won: row.winner === row.side,
    worn: 100 - strengthLeft(row.state, foe) / 10,
  };
  const turn = await settleGuard(client, row.target ?? "", fight, now);
  if (turn) result.guard = turn;
}

/** Told once a day about each guest: whoever comes ten times in a row does not ring ten times. */
async function duelNote(client: PoolClient, row: FieldBattleRow): Promise<NoteText | null> {
  const duel = row.owner_result?.duel;
  if (!duel) return null;
  const { rowCount } = await client.query(
    `SELECT 1 FROM field_battles WHERE kind = 'duel' AND status = 'finished' AND player_id = $1 AND owner_id = $2
       AND id <> $3 AND finished_at > now() - interval '1 day' LIMIT 1`,
    [row.player_id, row.owner_id, row.id],
  );
  if (rowCount) return null;
  const how =
    row.winner === row.side ? "Твоїх подолано." : row.winner === "draw" ? "Розійшлися внічию." : "Твої вистояли!";
  return { title: `Герць: ${duel.rival}`, text: `${how} Рахунок ${duel.own} : ${duel.foe}.` };
}

async function ownerNote(client: PoolClient, row: FieldBattleRow): Promise<NoteText | null> {
  if (row.kind === "duel") return duelNote(client, row);
  if (row.kind !== "siege") return null;
  const broken = row.owner_result?.broken ?? 0;
  const mend = broken > 0 ? ` Полагодь укріплення: зламано ${broken}.` : "";
  if (row.winner === row.side) {
    return { title: "Замок узяли", text: `Частину припасів винесли. Кілька днів замок під щитом.${mend}` };
  }
  return { title: "Замок вистояв", text: `Облогу відбито.${mend}` };
}

/** Writes down whom the player has met on the field and felled. Returns those beaten for the first time. */
async function noteFoes(
  client: PoolClient,
  row: FieldBattleRow,
  player: ArmyRow,
  context: FieldContext,
  won: boolean,
): Promise<string[]> {
  const felled: Army = {};
  for (const s of row.state.squads) {
    const troop = context.troops[s.troop];
    if (s.side === row.side || !troop) continue;
    const came = Math.ceil(s.maxHp / (troop.hp * 100));
    const left = s.status === "dead" ? 0 : fightersOf(s, troop);
    felled[s.troop] = (felled[s.troop] ?? 0) + Math.max(0, came - left);
  }
  const { bestiary, firsts } = afterBattle(player.bestiary, felled, won);
  await client.query("UPDATE army_players SET bestiary = $2 WHERE player_id = $1", [
    row.player_id,
    JSON.stringify(bestiary),
  ]);
  return firsts;
}

/** Everybody who lives on the map: the kinds a bestiary is about. */
const wildKinds = async (client: PoolClient): Promise<Set<string>> =>
  new Set(Object.values((await gameSources(client)).wilds.byTerrain).flatMap((list) => list.map((w) => w.troop)));

/**
 * The card of a house left by the beaten: a golden one from the boss of a great lair and from the beast of the day, of
 * any house the player does not know; now and then a hidden house of their own nation from anybody.
 */
async function cardFrom(
  client: PoolClient,
  row: FieldBattleRow,
  player: ArmyRow,
  rng: Rng,
): Promise<{ id: string; golden: boolean } | null> {
  const { campaign, estate } = loadFieldContent();
  const houses = await readHouses(client, row.player_id);
  const unknown = (await gameSources(client)).dwellings.filter((d) => !isKnown(d, player, houses));
  const pick = (list: typeof unknown, chance: number) =>
    list.length > 0 && rng.int(1, 100) <= chance ? (list[rng.int(0, list.length - 1)]?.id ?? null) : null;
  const golden = pick(unknown, goldenChance(await lairLevelOf(client, row), campaign.lair, estate));
  if (golden) return { id: golden, golden: true };
  const own = pick(
    unknown.filter((d) => d.nation === player.nation),
    campaign.cardChance,
  );
  return own ? { id: own, golden: false } : null;
}

/** Fighters come home; a victory brings loot, beaten enemies who join, and now and then a card. */
async function finish(client: PoolClient, row: FieldBattleRow, context: FieldContext, now = gameNow()): Promise<void> {
  row.status = "finished";
  row.winner = row.state.winner;
  row.result = { home: {}, lost: {}, joined: {}, loot: {}, card: null };
  if (row.army !== "own") return;
  if (row.kind === "duel") return endDuel(client, row, now);
  if (row.kind === "guard") return endGuard(client, row, now);
  const { campaign } = loadFieldContent();
  const mine = row.state.squads.filter((s) => s.side === row.side);
  const { returnShare, novice } = nextBattle(
    campaign,
    await battlesFought(client, row.player_id),
    await rescuedAt(client, row.player_id, now),
  );
  const { home, lost } = comeHome(row.sent, alive(mine, context), returnShare, context.troops);
  row.result = { ...row.result, home, lost };
  // Two players may besiege each other at once: their armies are always locked in the same order.
  if (row.owner_id !== null) await lockArmies(client, [row.player_id, row.owner_id]);
  const plunder = row.kind === "siege" ? await endSiege(client, row, context) : {};
  const player = await lockArmy(client, row.player_id);
  const won = row.winner === row.side;
  const paid = !won || (await paysToday(client, row, player, now));
  const prize = await prizeOf(client, row);
  const xp = lessonOf(row, paid, prize.xp);
  await dismissLeader(client, row, row.result, xp, novice > 0);
  await addPlayerXp(client, row.player_id, xp);
  if (!paid) row.result.unpaid = true;
  const { news, inBands } = await settleBands(
    client,
    row.player_id,
    { id: row.id, name: plainName(row), won, squads: mine, returnShare },
    context.troops,
  );
  if (news.length > 0) row.result.bands = news;
  // A practice battle is made up; only those who really live on the map are written down.
  const firsts = row.kind === "lair" ? await noteFoes(client, row, player, context, won) : [];
  let back = takeFromArmy(home, inBands) ?? {};
  if (won && paid) {
    const rng = createRng(seedFromString(`spoils:${row.id}`));
    const foes = row.state.squads.filter((s) => s.side !== row.side);
    const beaten = foes[rng.int(0, Math.max(0, foes.length - 1))];
    const troop = beaten && context.troops[beaten.troop];
    if (beaten && troop) {
      const came = Math.ceil(beaten.maxHp / (troop.hp * 100));
      const joined = Math.floor((came * campaign.joinShare) / 100);
      if (joined > 0) row.result.joined = { [beaten.troop]: joined };
    }
    const beast = await tamed(client, row, player);
    if (beast) row.result.joined = beast;
    back = addToArmy(back, row.result.joined);

    if (row.kind === "scenario" && stakeOf(campaign, row.stake).loot > 100) row.result.stake = row.stake ?? "";
    if (row.kind === "lair" && row.target) await clearObject(client, row.target);
    const beasts = await wildKinds(client);
    const first = firsts.filter((troop) => beasts.has(troop));
    if (first.length > 0) row.result.firsts = first;
    const scenario = scenarioOf(row);
    if (
      row.kind === "lair" &&
      squadsWorth(scenario[row.side].squads, context.troops) <=
        boldWorth(squadsWorth(scenario[otherSide(row.side)].squads, context.troops), campaign.lair)
    ) {
      row.result.bold = boldLoot(prize.loot, campaign.lair);
    }
    const treasure = addUp(prize.loot, row.result.bold ?? {});
    const loot = first.reduce((sum) => addUp(sum, campaign.firstWin), treasure);
    if (Object.values(loot).some((n) => (n ?? 0) > 0)) {
      await changeWalletInTransaction(client, row.player_id, loot, {
        reason: "battle_loot",
        ref: `field:${row.id}`,
        idempotencyKey: `field:${row.id}`,
      });
      row.result.loot = loot;
    }
    row.result.loot = addUp(row.result.loot, plunder);

    const card = await cardFrom(client, row, player, rng);
    if (card) {
      row.result.card = card.id;
      if (card.golden) row.result.golden = true;
      await learnHouse(client, player, card.id);
    }
  }
  await saveArmy(client, row.player_id, addToArmy(player.army, back), { ended: row.id });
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
  const { rows } = await pool.query<{ owner_id: string | null }>("SELECT owner_id FROM field_battles WHERE id = $1", [
    battleId,
  ]);
  // The owner of a besieged castle watches; the battle is led by the besieger and by the owner's doctrine.
  const row = await withBattle(pool, battleId, rows[0]?.owner_id === playerId ? null : playerId, now);
  // Whoever looks at the field sees what the notes were about.
  await pool.query("UPDATE notes SET read_at = now() WHERE player_id = $1 AND ref = $2 AND read_at IS NULL", [
    playerId,
    battleId,
  ]);
  return row;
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

/** The next ticks at once: only beasts and the player are on the field. A siege keeps to its hours. */
export async function hurryFieldBattle(
  pool: Pool,
  playerId: string,
  battleId: string,
  ticks: number,
  now = gameNow(),
): Promise<FieldBattleRow> {
  return withBattle(pool, battleId, playerId, now, undefined, ticks);
}

/** Stops the clock or lets it go on. Orders can be given meanwhile. Somebody else's castle does not wait. */
export async function pauseFieldBattle(
  pool: Pool,
  playerId: string,
  battleId: string,
  on: boolean,
  now = gameNow(),
): Promise<FieldBattleRow> {
  return withBattle(pool, battleId, playerId, now, (row) => {
    if (row.status === "finished" || row.kind === "siege" || row.state.phase !== "fight") return;
    if (!on) goOn(row, now);
    else row.paused_at ??= new Date(now);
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

/** Whose battle it is: the one who leads it, or the owner of a castle under siege. A guest's friendly battle waits for nobody. */
const theirs = "(player_id = $1 OR (owner_id = $1 AND kind = 'siege'))";

/** Battles that still go on, then the latest finished ones that can be looked at again. Missed ticks are played first. */
export async function listFieldBattles(
  pool: Pool,
  playerId: string,
  now = gameNow(),
  finished = 8,
): Promise<FieldBattleRow[]> {
  const active = await pool.query<{ id: string }>(
    `SELECT id FROM field_battles WHERE ${theirs} AND status = 'active'`,
    [playerId],
  );
  // A line in the list is not the battle itself: whatever has just come to an end is still news.
  for (const { id } of active.rows) await refreshFieldBattle(pool, id, now);
  const { rows } = await pool.query<FieldBattleRow>(
    `(SELECT * FROM field_battles WHERE ${theirs} AND status = 'active')
     UNION ALL
     (SELECT * FROM field_battles WHERE ${theirs} AND status = 'finished' AND state->>'map' <> $3
      ORDER BY finished_at DESC LIMIT $2)`,
    [playerId, finished, FORGOTTEN],
  );
  return rows.sort(
    (a, b) =>
      Number(a.status === "finished") - Number(b.status === "finished") ||
      b.created_at.getTime() - a.created_at.getTime(),
  );
}

/** Plays the sieges of a castle up to now, so that one that has ended does not hold its owner or the next army. */
export async function settleSieges(pool: Pool, castle: { id: string } | { owner: string }, now = gameNow()) {
  const [by, value] = "id" in castle ? ["target", castle.id] : ["owner_id::text", castle.owner];
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM field_battles WHERE kind = 'siege' AND ${by} = $1 AND status = 'active'`,
    [value],
  );
  for (const { id } of rows) await refreshFieldBattle(pool, id, now);
}

// ---------------------------------------------------------------------------------------------------
// What the player sees. A battle is told to the one who leads it, or to the owner of the castle in it.

const sideFor = (row: Pick<FieldBattleRow, "side" | "player_id">, viewer: string): FieldSide =>
  viewer === row.player_id ? row.side : otherSide(row.side);

export function summaryOf(row: FieldBattleRow, viewer = row.player_id): FieldBattleSummary {
  const { state } = row;
  const side = sideFor(row, viewer);
  const mine = viewer === row.player_id;
  const length = tickMs(row);
  return {
    id: row.id,
    kind: row.kind,
    ...(row.kind === "guard" && row.target !== null ? { sight: row.target } : {}),
    mine,
    scenario: row.scenario,
    name: mine
      ? scenarioOf(row).name
      : `${row.kind === "duel" ? "Герць" : "Оборона"}: ${scenarioOf(row).attacker.name}`,
    side,
    army: row.army,
    format: state.format,
    status: row.status,
    tick: state.tick,
    tickSeconds: length / 1000,
    nextTickAt:
      row.status === "active" && row.clock_from && !row.paused_at
        ? new Date(row.clock_from.getTime() + (state.tick + 1) * length).toISOString()
        : null,
    paused: row.status === "active" && row.paused_at !== null,
    winner: row.winner,
    points: state.sides[side].points,
    own: Math.round(strengthLeft(state, side) / 10),
    foe: Math.round(strengthLeft(state, otherSide(side)) / 10),
    createdAt: row.created_at.toISOString(),
  };
}

/** The ground of a battle and what the player may know about it. */
export async function stageReply(pool: Pool, playerId: string, battleId: string): Promise<FieldStageReply> {
  const { rows } = await pool.query<
    StageRow & Pick<FieldBattleRow, "player_id" | "side" | "army"> & { nation: PlayerNation | null }
  >(
    `SELECT b.id, b.scenario, b.plan, b.place_id, b.player_id, b.side, b.army, a.nation
     FROM field_battles b LEFT JOIN army_players a ON a.player_id = b.player_id
     WHERE b.id = $1 AND (b.player_id = $2 OR b.owner_id = $2)`,
    [battleId, playerId],
  );
  const row = rows[0];
  if (!row) throw new FieldError("not_found", "Такої битви немає.");
  let scenario = scenarioOf(row);
  if (row.army === "own" && !row.plan && row.nation) scenario = visited(scenario, nationNames[row.nation]);
  return { map: await mapOf(pool, row), stage: { ...stageOf(scenario), player: sideFor(row, playerId) } };
}

/** The battle for its player: no random generator, no enemy plans. Events after the tick `since`. */
export function replyOf(row: FieldBattleRow, since = 0, now = gameNow(), viewer = row.player_id): FieldBattleReply {
  const side = sideFor(row, viewer);
  const mine = viewer === row.player_id;
  return {
    ...summaryOf(row, viewer),
    now: new Date(now).toISOString(),
    auto: mine ? row.auto : true,
    view: viewField(row.state, side),
    events: row.events.filter((e) => e.tick > since && heardBy(row.state, side, [e.event]).length > 0),
    film: since > 0 && row.state.tick - since > 1 ? filmFor(row.film, row.state, side, since) : [],
    result: mine ? row.result : row.owner_result,
  };
}
