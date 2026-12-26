import { randomInt, randomUUID } from "node:crypto";
import {
  ambush,
  atHome,
  type CastlePreview,
  castleScenario,
  type FieldContext,
  type FieldStart,
  findZones,
  fromSide,
  type LairAttack,
  type LairPreview,
  mayCome,
  type OwnSquads,
  otherSide,
  type SentSquads,
  type SiegeAttack,
  type SquadHero,
  startScenario,
  visited,
} from "@atlas/battle/field";
import {
  type Army,
  addToArmy,
  boldLoot,
  boldWorth,
  CASTLE,
  cellCenter,
  createRng,
  enemyOfWorth,
  type FieldMap,
  type FieldScenario,
  foeAt,
  lairArmy,
  lairLevel,
  lairLoot,
  nextBattle,
  type PlayerNation,
  type SquadBand,
  sendOff,
  stakeOf,
  type Terrain,
  takeFromArmy,
  troopWorth,
} from "@atlas/shared";
import { takeBands } from "../army/bands";
import { ArmyError } from "../army/errors";
import { gameSources } from "../army/forge";
import { CAPTAIN, listLeaders, takeLeader } from "../army/leaders";
import { type ArmyRow, battlesFought, castleSquads, lockArmy, saveArmy, standing } from "../army/service";
import { loadBattleConfig } from "../battles/config";
import { previewSiege, siegeMessages } from "../battles/service";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction } from "../economy/wallet";
import { presenceProblem } from "../location/presence";
import { loadReach } from "../location/reach";
import { getPlayerCell } from "../location/store";
import { getLair, type LairView } from "../world/lairs";
import { loadFieldContent } from "./content";
import { FieldError } from "./errors";
import { findCastle, type Hold, holdOf, scout, strongholdOf } from "./fort";
import { homeGround } from "./home";
import { carryNote, saveNote } from "./notes";
import { fieldAt } from "./place";
import type { FieldBattleRow } from "./service";
import { scenarioOf } from "./stage";
import type { TileSource } from "./tiles";

const MOST_SQUADS = 12;

export const nationNames: Record<PlayerNation, string> = {
  volnytsia: "Вольниця",
  kniazivstvo: "Князівство",
  zona: "Зона",
};

export async function contextOf(db: Pool | PoolClient): Promise<FieldContext> {
  return { rules: loadFieldContent().rules, troops: (await gameSources(db)).troops };
}

/** How many of whom leave home for these squads. */
export function headCount(squads: OwnSquads, troops: FieldContext["troops"]): Army {
  const { squadsMin } = loadFieldContent().campaign;
  if (squads.length < squadsMin) {
    throw new FieldError("too_few_squads", `Потрібно щонайменше ${squadsMin} загони.`);
  }
  if (squads.length > MOST_SQUADS) throw new FieldError("bad_squad", `Не більше ${MOST_SQUADS} загонів.`);
  const sent: Army = {};
  for (const { troop, count } of squads) {
    const kind = troops[troop];
    if (!kind || count > kind.count) throw new FieldError("bad_squad", "Такого загону не буває.");
    sent[troop] = (sent[troop] ?? 0) + count;
  }
  return sent;
}

export const worthOf = (squads: OwnSquads, troops: FieldContext["troops"]): number =>
  squads.reduce((sum, s) => {
    const troop = troops[s.troop];
    return troop ? sum + troopWorth(troop, s.count) : sum;
  }, 0);

/**
 * The player's squads take their side of the scenario. The leader goes with fighters of their own kind, or two squads
 * would wear one face; without them with the first crowd, not with a lone beast.
 */
function withOwnArmy(
  scenario: FieldScenario,
  squads: SentSquads,
  bands: ReadonlyMap<string, SquadBand>,
  leader: SquadHero | null,
  troops: FieldContext["troops"],
  made: boolean,
): FieldScenario {
  const kin = squads.findIndex((s) => s.troop === leader?.model);
  const crowd = squads.findIndex((s) => (troops[s.troop]?.count ?? 0) > 5);
  const lead = kin >= 0 ? kin : Math.max(0, crowd);
  return {
    ...scenario,
    [scenario.player]: {
      ...scenario[scenario.player],
      squads: [
        ...squads.map(({ troop, count, band: id }, i) => {
          const band = id === undefined ? undefined : bands.get(id);
          return { troop, count, ...(band ? { band } : {}), ...(leader && i === lead ? { hero: leader } : {}) };
        }),
        // Siege engines and other helpers of this one battle.
        ...(made ? scenario[scenario.player].squads : []),
      ],
    },
  };
}

export interface Launch {
  kind: FieldBattleRow["kind"];
  /** What is attacked: the id of a lair, a castle or a sight. */
  target: string | null;
  scenario: FieldScenario;
  /** The scenario is made for this battle and is not in the content. */
  made: boolean;
  map: FieldMap;
  placeId: string | null;
  seed: number;
  /** The player's own fighters; null for a try-out with the army of the scenario. */
  own: { squads: SentSquads; leader: string | undefined } | null;
  /** What the player has staked on a ready battle. */
  stake?: string | null;
  /** Something that must happen together with the start, under its locks: a siege is paid for, its defenders called. */
  prepare?: (client: PoolClient, battleId: string) => Promise<Prepared>;
}
/** The army is the player's own, so it goes under the flag of their nation, and nobody else on the field does. */
function underFlag(scenario: FieldScenario, name: string): FieldScenario {
  const foe = otherSide(scenario.player);
  const flagged = { ...scenario, [scenario.player]: { ...scenario[scenario.player], name } };
  return flagged[foe].name === name ? { ...flagged, [foe]: { ...flagged[foe], name: "Чужа дружина" } } : flagged;
}

interface Prepared {
  scenario: FieldScenario;
  owner: { id: string; sent: Army };
}

/**
 * Calls the squads to the field. The battle itself starts with `beginFieldBattle`. Own fighters leave home at
 * once, so nobody fights in two battles; those who live come back when it ends.
 */
export async function launch(
  pool: Pool,
  playerId: string,
  context: FieldContext,
  plan: Launch,
): Promise<FieldBattleRow> {
  const { campaign } = loadFieldContent();
  const sent = plan.own ? headCount(plan.own.squads, context.troops) : {};
  return withTransaction(pool, async (client) => {
    // One player's starts go one after another, so the limit of battles holds.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`field:${playerId}`]);
    const active = await client.query<{ target: string | null }>(
      "SELECT target FROM field_battles WHERE player_id = $1 AND status = 'active'",
      [playerId],
    );
    if (active.rows.length >= campaign.parallel) {
      throw new FieldError("too_many_battles", `Ти вже ведеш ${campaign.parallel} битви. Спершу заверши одну.`);
    }
    if (plan.target !== null && active.rows.some((b) => b.target === plan.target)) {
      throw new FieldError("already_there", "Твоє військо вже б'ється тут.");
    }

    const id = randomUUID();
    const prepared = await plan.prepare?.(client, id);
    let scenario = prepared?.scenario ?? plan.scenario;
    let leader: SquadHero | null = null;
    if (plan.own) {
      let own: ArmyRow;
      try {
        own = await lockArmy(client, playerId);
      } catch (error) {
        if (error instanceof ArmyError) throw new FieldError("no_nation", error.message);
        throw error;
      }
      const { holdings, muster } = await standing(client, own);
      const named = await takeBands(client, playerId, id, plan.own.squads);
      if (!named) throw new FieldError("band_away", "Цей загін уже не вдома. Подивись, хто лишився.");
      // Whoever is in a band comes with it, the others come out of the nameless army.
      const left = takeFromArmy(own.army, takeFromArmy(sent, named.fighters) ?? {});
      if (!left) throw new FieldError("not_enough_fighters", "Удома немає стільки бійців.");
      leader = await takeLeader(client, playerId, id, plan.own.leader);
      if (!leader && plan.own.leader !== undefined) {
        throw new FieldError("leader_busy", "Цей герой зараз не може вести битву.");
      }
      const most = muster.most[leader?.id ?? CAPTAIN] ?? MOST_SQUADS;
      if (plan.own.squads.length > most) {
        throw new FieldError("bad_squad", `${leader?.name ?? "Військо"}: місця лише для ${most} загонів.`);
      }
      // Whoever is recovering lends their squads. If nobody was named, it does not matter whose the squads are.
      const resting = (await listLeaders(client, playerId)).filter((l) => l.outUntil !== null).map((l) => l.id);
      const lenders = plan.own.leader === undefined ? Object.keys(holdings) : [CASTLE, ...resting];
      const slots = sendOff(holdings, { leader: leader?.id ?? null, battle: id, lenders }, plan.own.squads);
      if (!slots) {
        throw new FieldError("not_with_hero", "Хтось із них з іншим героєм або за брамою. Спершу переклади загони.");
      }
      await saveArmy(client, playerId, left, { slots, begun: id });
      scenario = withOwnArmy(scenario, plan.own.squads, named.bands, leader, context.troops, plan.made);
      if (plan.kind !== "duel") scenario = underFlag(scenario, nationNames[own.nation]);
    }
    const { battle } = startScenario(plan.map, scenario, context, id, plan.seed);
    const { rows } = await client.query<FieldBattleRow>(
      `INSERT INTO field_battles (id, player_id, kind, target, scenario, plan, place_id, side, army, sent, leader, state,
         owner_id, owner_sent, stake)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING *`,
      [
        id,
        playerId,
        plan.kind,
        plan.target,
        scenario.id,
        plan.made ? JSON.stringify(scenario) : null,
        plan.placeId,
        scenario.player,
        plan.own ? "own" : "scenario",
        JSON.stringify(sent),
        leader?.id ?? null,
        JSON.stringify(battle),
        prepared?.owner.id ?? null,
        prepared ? JSON.stringify(prepared.owner.sent) : null,
        plan.stake ?? null,
      ],
    );
    return rows[0] as FieldBattleRow;
  });
}

export const newSeed = () => randomInt(1, 2_147_483_647);

/** A ready scenario of the content. With the player's own fighters the enemy is about as strong as they are. */
export async function startFieldBattle(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  start: FieldStart,
  log?: (msg: string) => void,
): Promise<FieldBattleRow> {
  const { campaign, maps } = loadFieldContent();
  const ready = scenarioOf({ scenario: start.scenario, plan: null });
  const home = ready.home ? await homeGround(pool, tiles, playerId, log) : null;
  if (ready.home && !home) throw new FieldError("no_castle", "Спершу заклади замок: бій іде на його вулиці.");
  const base = home ? atHome(ready, home.map, home, home.owner) : ready;
  const context = await contextOf(pool);
  const seed = newSeed();
  const stake = stakeOf(campaign, start.stake);
  let scenario: FieldScenario = { ...base, format: start.format ?? base.format };
  if (start.army === "own") {
    const { rows } = await pool.query<{ nation: PlayerNation }>(
      "SELECT nation FROM army_players WHERE player_id = $1",
      [playerId],
    );
    if (rows[0]) scenario = visited(scenario, nationNames[rows[0].nation]);
    const foe = otherSide(scenario.player);
    const spread = createRng(seed).int(-campaign.foeSpread, campaign.foeSpread);
    const share = foeAt(stake, nextBattle(campaign, await battlesFought(pool, playerId)).foeShare);
    const worth = (worthOf(start.squads, context.troops) * base.foeShare * share * (100 + spread)) / 1_000_000;
    scenario = {
      ...scenario,
      [foe]: { ...scenario[foe], squads: enemyOfWorth(scenario[foe].squads, context.troops, worth) },
      // Whoever is lent to a scenario made for its place would come as helpers of the player's own army.
      ...(home ? { [scenario.player]: { ...scenario[scenario.player], squads: [] } } : {}),
    };
  }
  return launch(pool, playerId, context, {
    kind: "scenario",
    target: null,
    scenario,
    made: home !== null,
    map: home?.map ?? (maps.get(scenario.map) as FieldMap),
    placeId: home?.placeId ?? null,
    seed,
    own: start.army === "own" ? { squads: start.squads, leader: start.leader } : null,
    stake: start.army === "own" ? stake.id : null,
  });
}

/**
 * Armies of the first battle stand closer than usual: it is over in three minutes, and a phone shows both of them at
 * once. Centimetres from the edge.
 */
const FIRST_EDGE = 12_000;
/** The first battle looks for a street or a square: between courtyards of an old town nobody sees their fighters. */
const FIRST_LANE = 65;
/** A lair or a sight is fought for where it is, but not among roofs when there is a street near by. */
export const PLACE_LANE = 45;

/**
 * The streets around the player, for the first battle: it is a lesson played on the phone, and nothing depends on
 * it. The field is cut around the middle of the map cell, so it does not tell where exactly the player is.
 */
export async function firstField(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  log?: (msg: string) => void,
): Promise<FieldMap> {
  const here = await getPlayerCell(pool, playerId);
  if (!here)
    throw new FieldError("location_required", "Телефон ще шукає, де ти. Зачекай кілька секунд і спробуй знову.");
  const place = await fieldAt(
    pool,
    tiles,
    {
      // Fields are kept: another rule needs another name.
      key: `first:${FIRST_EDGE}:${FIRST_LANE}:${here.cell}`,
      name: "Твій квартал",
      ...cellCenter(here.cell),
      zones: (map) => findZones(map, FIRST_EDGE),
      lane: FIRST_LANE,
    },
    log,
  );
  if (!place) throw new FieldError("no_ground", "Поруч не знайшлося поля для бою.");
  return place.map;
}

// ---------------------------------------------------------------------------------------------------
// Lairs on the map

async function lairProblem(pool: Pool, playerId: string, lair: LairView): Promise<FieldError | null> {
  if (lair.cleared) return new FieldError("already_cleared", "Це лігво вже зачистили.");
  const { timing } = loadBattleConfig();
  const problem = await presenceProblem(pool, playerId, lair.cell, {
    maxAgeMinutes: timing.startLocationMaxAgeMinutes,
    maxSteps: loadReach().cellSteps,
  });
  if (problem === "too_far") return new FieldError(problem, "Підійди ближче до лігва, щоб почати бій.");
  if (problem) return new FieldError(problem, "Телефон ще шукає, де ти. Зачекай кілька секунд і спробуй знову.");
  return null;
}

async function findLair(pool: Pool, lairId: string, now: number): Promise<LairView & { terrain: Terrain }> {
  const lair = await getLair(pool, lairId, now);
  if (!lair) throw new FieldError("not_found", "Такого лігва немає.");
  return lair as LairView & { terrain: Terrain };
}

/** Who sits in a lair and what stands in the way of a battle. */
export async function previewLair(pool: Pool, playerId: string, lairId: string, now = gameNow()): Promise<LairPreview> {
  const rules = loadFieldContent().campaign.lair;
  const lair = await findLair(pool, lairId, now);
  const { troops, wilds } = await gameSources(pool);
  const army = lairArmy(lair, troops, wilds, rules);
  const level = lairLevel(rules, lair.level);
  return {
    id: lair.id,
    name: army.name,
    hint: army.hint,
    level: lair.level,
    format: level.format,
    squads: army.squads.map(({ troop, count }) => ({ troop, count: count ?? troops[troop]?.count ?? 1 })),
    face: army.face,
    worth: army.worth,
    loot: lairLoot(lair, rules),
    bold: { worth: boldWorth(army.worth, rules), loot: boldLoot(lairLoot(lair, rules), rules) },
    problem: (await lairProblem(pool, playerId, lair))?.message ?? null,
  };
}

/**
 * A battle against a lair, on the real streets around it. The player must stand near it to start; after that
 * the battle goes on wherever they are.
 */
export async function attackLair(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  lairId: string,
  attack: LairAttack,
  { now = gameNow(), log }: { now?: number; log?: (msg: string) => void } = {},
): Promise<FieldBattleRow> {
  const { campaign, maps } = loadFieldContent();
  const rules = campaign.lair;
  const lair = await findLair(pool, lairId, now);
  const problem = await lairProblem(pool, playerId, lair);
  if (problem) throw problem;

  const { troops, wilds } = await gameSources(pool);
  const army = lairArmy(lair, troops, wilds, rules);
  const level = lairLevel(rules, lair.level);
  // Fighters are counted before the map is asked for: a wrong army should not make anybody wait.
  headCount(attack.squads, troops);
  const place = await fieldAt(
    pool,
    tiles,
    { key: `lair:${lair.id}`, name: army.name, lat: lair.lat, lng: lair.lng, lane: PLACE_LANE },
    log,
  );
  const map = place?.map ?? maps.get(rules.spareFields[lair.terrain] ?? "") ?? [...maps.values()][0];
  if (!map) throw new Error("no fields in the content");
  const scenario: FieldScenario = {
    id: "lair",
    name: place ? `${army.name}, ${map.name}` : army.name,
    about: army.hint,
    map: map.id,
    format: level.format,
    foeShare: 100,
    player: "attacker",
    attacker: { name: "Твоє військо", doctrine: "defensive", squads: [] },
    defender: {
      name: army.name,
      doctrine: army.doctrine,
      squads: army.flanks ? ambush(map, army.squads) : army.squads,
    },
    structures: [],
  };
  return launch(
    pool,
    playerId,
    { rules: loadFieldContent().rules, troops },
    {
      kind: "lair",
      target: lair.id,
      scenario,
      made: true,
      map,
      placeId: place?.id ?? null,
      seed: newSeed(),
      own: { squads: attack.squads, leader: attack.leader },
    },
  );
}

// ---------------------------------------------------------------------------------------------------
// Castles

/** What besieging a castle costs and what stands in the way. */
async function siegeTerms(db: Pool | PoolClient, playerId: string, castleId: string, now: number) {
  const { cost, problems } = await previewSiege(db, playerId, castleId, now);
  // Big battles count their own limit.
  const problem = problems.find((p) => p !== "too_many_battles");
  return { cost, problem: problem ? siegeMessages[problem] : null };
}

export async function previewCastle(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  castleId: string,
  now = gameNow(),
): Promise<CastlePreview> {
  const castle = await findCastle(pool, "id", castleId);
  if (!castle) throw new FieldError("not_found", "Такого замку немає.");
  const hold = await holdOf(pool, tiles, castle);
  return { ...(await scout(pool, hold)), ...(await siegeTerms(pool, playerId, castleId, now)) };
}

/**
 * Besieges somebody's castle on its real streets, from the side the besieger has chosen, with the fort its owner has
 * drawn. The price of the siege buys rams, except over a river. The garrison that is at home fights by the owner's
 * doctrine, together with the townsfolk.
 */
export async function besiegeCastle(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  castleId: string,
  attack: SiegeAttack,
  { now = gameNow(), log }: { now?: number; log?: (msg: string) => void } = {},
): Promise<FieldBattleRow> {
  const { fort: rules } = loadFieldContent();
  const castle = await findCastle(pool, "id", castleId);
  if (!castle) throw new FieldError("not_found", "Такого замку немає.");
  const context = await contextOf(pool);
  headCount(attack.squads, context.troops);
  const hold = await holdOf(pool, tiles, castle, log);
  const side = attack.side ?? hold.side;
  const way = hold.ways[side];
  if (!mayCome(way, attack.squads, context.troops, rules)) {
    throw new FieldError(
      "siege_refused",
      way === "water"
        ? `Через воду підуть лише ті, хто летить або плаває: їх треба щонайменше ${rules.siege.crossShare} % загонів.`
        : "З цього боку до замку не підступити.",
    );
  }
  // Nobody carries a ram over a river.
  const rams = way === "water" ? [] : rules.siege.engines.map((e) => ({ ...e, temporary: true }));
  const scenario = async (db: Pool | PoolClient, fort: Hold["fort"]) =>
    castleScenario(
      await strongholdOf(db, hold, fort, side),
      {
        id: "siege",
        name: `Облога: ${castle.owner_name}`,
        about: "Проломи ворота або знайди обхід між будинками. Замок тримають залога й містяни.",
        format: rules.siege.format,
        player: "attacker",
      },
      { name: "Твоє військо", doctrine: "aggressive", squads: rams },
      rules,
    );

  const alarm = {
    title: "Твій замок в облозі",
    text: `Ворог прийшов ${fromSide[side]}. Залога й містяни стали на стіни, подивись, як вони тримаються.`,
  };
  const row = await launch(pool, playerId, context, {
    kind: "siege",
    target: castle.id,
    scenario: await scenario(pool, hold.fort),
    made: true,
    map: hold.place.map,
    placeId: hold.place.id,
    seed: newSeed(),
    own: { squads: attack.squads, leader: attack.leader },
    prepare: async (client, battleId) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`siege:${castle.id}`]);
      const { cost, problem } = await siegeTerms(client, playerId, castle.id, now);
      if (problem) throw new FieldError("siege_refused", problem);
      // Both armies are locked in one order, so two players who besiege each other do not wait forever.
      await lockArmies(client, [playerId, castle.owner_id]);
      await changeWalletInTransaction(
        client,
        playerId,
        Object.fromEntries(Object.entries(cost).map(([resource, n]) => [resource, -(n ?? 0)])),
        { reason: "siege", ref: `field:${battleId}`, idempotencyKey: `siege:${battleId}` },
      );
      const { rows } = await client.query<Pick<Hold["fort"], "pieces" | "doctrine">>(
        "SELECT pieces, doctrine FROM castle_forts WHERE castle_id = $1 FOR UPDATE",
        [castle.id],
      );
      const fort = rows[0] ?? hold.fort;
      const garrison = await castleSquads(client, castle.owner_id);
      const sent = garrison.reduce<Army>((all, { troop, count }) => addToArmy(all, { [troop]: count }), {});
      if (garrison.length > 0) {
        const owner = await lockArmy(client, castle.owner_id);
        const { holdings } = await standing(client, owner);
        const slots = sendOff(holdings, { leader: CASTLE, battle: battleId }, garrison) ?? holdings;
        await saveArmy(client, castle.owner_id, takeFromArmy(owner.army, sent) ?? owner.army, {
          slots,
          begun: battleId,
        });
      }
      await saveNote(client, castle.owner_id, battleId, alarm);
      return { scenario: await scenario(client, { ...fort, garrison }), owner: { id: castle.owner_id, sent } };
    },
  });
  carryNote(castle.owner_id, { ...alarm, ref: row.id });
  return row;
}

/** Locks the armies of several players, always in the same order. */
export async function lockArmies(client: PoolClient, players: readonly string[]): Promise<void> {
  await client.query("SELECT 1 FROM army_players WHERE player_id = ANY($1::uuid[]) ORDER BY player_id FOR UPDATE", [
    players,
  ]);
}
