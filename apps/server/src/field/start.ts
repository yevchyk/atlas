import { randomInt, randomUUID } from "node:crypto";
import {
  type FieldContext,
  type FieldStart,
  type LairAttack,
  type LairPreview,
  type OwnSquads,
  otherSide,
  type SquadHero,
  startScenario,
} from "@atlas/battle/field";
import {
  type Army,
  createRng,
  enemyOfWorth,
  type FieldMap,
  type FieldScenario,
  lairArmy,
  lairLevel,
  type PlayerNation,
  type Terrain,
  takeFromArmy,
  troopWorth,
} from "@atlas/shared";
import { ArmyError } from "../army/errors";
import { gameSources } from "../army/forge";
import { takeLeader } from "../army/leaders";
import { type ArmyRow, lockArmy, saveArmy } from "../army/service";
import { loadBattleConfig } from "../battles/config";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { presenceProblem } from "../location/presence";
import { getLair, type LairView } from "../world/lairs";
import { loadFieldContent } from "./content";
import { FieldError } from "./errors";
import { fieldAt } from "./place";
import type { FieldBattleRow } from "./service";
import { scenarioOf } from "./stage";
import type { TileSource } from "./tiles";

const MOST_SQUADS = 12;

const nationNames: Record<PlayerNation, string> = {
  volnytsia: "Вольниця",
  kniazivstvo: "Князівство",
  zona: "Зона",
};

export async function contextOf(db: Pool | PoolClient): Promise<FieldContext> {
  return { rules: loadFieldContent().rules, troops: (await gameSources(db)).troops };
}

/** How many of whom leave home for these squads. */
function headCount(squads: OwnSquads, troops: FieldContext["troops"]): Army {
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

const worthOf = (squads: OwnSquads, troops: FieldContext["troops"]): number =>
  squads.reduce((sum, s) => {
    const troop = troops[s.troop];
    return troop ? sum + troopWorth(troop, s.count) : sum;
  }, 0);

/** The player's squads take their side of the scenario; the leader goes with the first crowd, not with a lone beast. */
function withOwnArmy(
  scenario: FieldScenario,
  squads: OwnSquads,
  leader: SquadHero | null,
  troops: FieldContext["troops"],
): FieldScenario {
  const lead = Math.max(
    0,
    squads.findIndex((s) => (troops[s.troop]?.count ?? 0) > 5),
  );
  return {
    ...scenario,
    [scenario.player]: {
      ...scenario[scenario.player],
      squads: squads.map(({ troop, count }, i) => ({
        troop,
        count,
        ...(leader && i === lead ? { hero: leader } : {}),
      })),
    },
  };
}

interface Launch {
  kind: FieldBattleRow["kind"];
  /** What is attacked: the id of a lair or a castle. */
  target: string | null;
  scenario: FieldScenario;
  /** The scenario is made for this battle and is not in the content. */
  made: boolean;
  map: FieldMap;
  placeId: string | null;
  seed: number;
  /** The player's own fighters; null for a try-out with the army of the scenario. */
  own: { squads: OwnSquads; leader: string | undefined } | null;
}

/**
 * Calls the squads to the field. The battle itself starts with `beginFieldBattle`. Own fighters leave home at
 * once, so nobody fights in two battles; those who live come back when it ends.
 */
async function launch(pool: Pool, playerId: string, context: FieldContext, plan: Launch): Promise<FieldBattleRow> {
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
    let { scenario } = plan;
    let leader: SquadHero | null = null;
    if (plan.own) {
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
      leader = await takeLeader(client, playerId, id, plan.own.leader);
      if (!leader && plan.own.leader !== undefined) {
        throw new FieldError("leader_busy", "Цей герой зараз не може вести битву.");
      }
      scenario = withOwnArmy(scenario, plan.own.squads, leader, context.troops);
      if (plan.made) {
        const side = scenario[scenario.player];
        scenario = { ...scenario, [scenario.player]: { ...side, name: nationNames[own.nation] } };
      }
    }
    const { battle } = startScenario(plan.map, scenario, context, id, plan.seed);
    const { rows } = await client.query<FieldBattleRow>(
      `INSERT INTO field_battles (id, player_id, kind, target, scenario, plan, place_id, side, army, sent, leader, state)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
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
      ],
    );
    return rows[0] as FieldBattleRow;
  });
}

const newSeed = () => randomInt(1, 2_147_483_647);

/** A ready scenario of the content. With the player's own fighters the enemy is about as strong as they are. */
export async function startFieldBattle(pool: Pool, playerId: string, start: FieldStart): Promise<FieldBattleRow> {
  const { campaign, maps } = loadFieldContent();
  const base = scenarioOf({ scenario: start.scenario, plan: null });
  const context = await contextOf(pool);
  const seed = newSeed();
  let scenario: FieldScenario = { ...base, format: start.format ?? base.format };
  if (start.army === "own") {
    const foe = otherSide(scenario.player);
    const spread = createRng(seed).int(-campaign.foeSpread, campaign.foeSpread);
    const worth = (worthOf(start.squads, context.troops) * base.foeShare * (100 + spread)) / 10_000;
    scenario = {
      ...scenario,
      [foe]: { ...scenario[foe], squads: enemyOfWorth(scenario[foe].squads, context.troops, worth) },
    };
  }
  return launch(pool, playerId, context, {
    kind: "scenario",
    target: null,
    scenario,
    made: false,
    map: maps.get(scenario.map) as FieldMap,
    placeId: null,
    seed,
    own: start.army === "own" ? { squads: start.squads, leader: start.leader } : null,
  });
}

// ---------------------------------------------------------------------------------------------------
// Lairs on the map

async function lairProblem(pool: Pool, playerId: string, lair: LairView): Promise<FieldError | null> {
  if (lair.cleared) return new FieldError("already_cleared", "Це лігво вже зачистили.");
  const { timing } = loadBattleConfig();
  const problem = await presenceProblem(pool, playerId, lair.cell, {
    maxAgeMinutes: timing.startLocationMaxAgeMinutes,
    maxSteps: timing.startMaxCellSteps,
  });
  if (problem === "too_far") return new FieldError(problem, "Підійди ближче до лігва, щоб почати бій.");
  if (problem) return new FieldError(problem, "Спершу надішли своє місцезнаходження.");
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
    level: lair.level,
    format: level.format,
    squads: army.squads.map(({ troop, count }) => ({ troop, count: count ?? troops[troop]?.count ?? 1 })),
    worth: army.worth,
    loot: level.loot,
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
  // Fighters are counted before the map is asked for: a wrong army should not make anybody wait.
  headCount(attack.squads, troops);
  const place = await fieldAt(
    pool,
    tiles,
    { key: `lair:${lair.id}`, name: army.name, lat: lair.lat, lng: lair.lng },
    log,
  );
  const map = place?.map ?? maps.get(rules.spareFields[lair.terrain] ?? "") ?? [...maps.values()][0];
  if (!map) throw new Error("no fields in the content");
  const level = lairLevel(rules, lair.level);
  const scenario: FieldScenario = {
    id: "lair",
    name: place ? `${level.name}, ${map.name}` : level.name,
    about: place
      ? `${army.name} не пускає перехожих. Поле битви — справжні вулиці довкола лігва.`
      : `${army.name} не пускає перехожих.`,
    map: map.id,
    format: level.format,
    foeShare: 100,
    player: "attacker",
    attacker: { name: "Твоє військо", doctrine: "aggressive", squads: [] },
    defender: { name: army.name, doctrine: rules.doctrine, squads: army.squads },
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
