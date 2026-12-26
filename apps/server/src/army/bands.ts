import { randomUUID } from "node:crypto";
import {
  type BandNews,
  type FieldContext,
  type NamedSquads,
  type SentSquads,
  type Squad,
  taleOf,
} from "@atlas/battle/field";
import {
  type Army,
  addToArmy,
  type Band,
  type BandView,
  bandAfter,
  bandInBattle,
  createRng,
  type FallenBand,
  glory,
  nameBand,
  rankOf,
  type SquadBand,
  type SquadTale,
  seedFromString,
} from "@atlas/shared";
import type { Pool, PoolClient } from "../db/pool";
import { loadFieldContent } from "../field/content";
import { ArmyError } from "./errors";

interface BandRow {
  id: string;
  troop: string;
  name: string;
  fighters: number;
  battles: number;
  wins: number;
  kills: number;
  scars: number;
  traits: string[];
  battle_id: string | null;
  fallen_at: Date | null;
  fallen_where: string | null;
}

const bandOf = (r: BandRow): Band => ({
  troop: r.troop,
  name: r.name,
  count: r.fighters,
  battles: r.battles,
  wins: r.wins,
  kills: r.kills,
  scars: r.scars,
  traits: r.traits,
});

/** So many of the fallen bands are shown. */
const REMEMBERED = 6;

/** The player's bands, the most experienced first, and the latest of those who have fallen. */
export async function listBands(
  db: Pool | PoolClient,
  playerId: string,
): Promise<{ bands: BandView[]; fallen: FallenBand[] }> {
  const { rows } = await db.query<BandRow>(
    `(SELECT * FROM army_bands WHERE player_id = $1 AND fallen_at IS NULL ORDER BY battles DESC, created_at)
     UNION ALL
     (SELECT * FROM army_bands WHERE player_id = $1 AND fallen_at IS NOT NULL ORDER BY fallen_at DESC LIMIT $2)`,
    [playerId, REMEMBERED],
  );
  return {
    bands: rows.filter((r) => !r.fallen_at).map((r) => ({ id: r.id, ...bandOf(r), battleId: r.battle_id })),
    fallen: rows.flatMap(({ id, troop, name, battles, kills, traits, fallen_at, fallen_where }) =>
      fallen_at
        ? [{ id, troop, name, battles, kills, traits, where: fallen_where ?? "", at: fallen_at.toISOString() }]
        : [],
    ),
  };
}

/** Those who are at home now, as they stand on the walls at night. */
export async function bandsAtHome(db: Pool | PoolClient, playerId: string): Promise<NamedSquads> {
  const { rows } = await db.query<BandRow>(
    `SELECT * FROM army_bands
     WHERE player_id = $1 AND fallen_at IS NULL AND battle_id IS NULL AND fighters > 0 ORDER BY created_at`,
    [playerId],
  );
  const { veterans: rules } = loadFieldContent();
  return rows.map((r) => ({ troop: r.troop, count: r.fighters, band: bandInBattle(rules, r.id, bandOf(r)) }));
}

/**
 * The night is over: the named squad that has done the most on the walls is a battle wiser. Nobody dies at night, so
 * there are no scars and nobody is missing. Null when none of them has done anything to speak of.
 */
export async function honourNight(
  client: PoolClient,
  playerId: string,
  { squads, won }: { squads: readonly Squad[]; won: boolean },
  troops: FieldContext["troops"],
): Promise<BandNews | null> {
  const { veterans: rules } = loadFieldContent();
  const [best] = squads
    .filter((s) => s.side === "defender" && s.band && s.kills >= rules.leastKills)
    .sort((a, b) => b.kills - a.kills);
  const troop = best && troops[best.troop];
  if (!troop || !best.band) return null;
  const { rows } = await client.query<BandRow>(
    "SELECT * FROM army_bands WHERE player_id = $1 AND id = $2 AND fallen_at IS NULL FOR UPDATE",
    [playerId, best.band.id],
  );
  if (!rows[0]) return null;
  const before = bandOf(rows[0]);
  const tale = taleOf(best, troop, { won, returnShare: 100 });
  const after = bandAfter(rules, before, { ...tale, alive: tale.sent, back: before.count }) ?? before;
  // It may be in another battle already: only what it has learned is written down.
  await client.query("UPDATE army_bands SET battles = $2, wins = $3, kills = $4, traits = $5 WHERE id = $1", [
    rows[0].id,
    after.battles,
    after.wins,
    after.kills,
    JSON.stringify(after.traits),
  ]);
  const rank = rankOf(rules, after.battles);
  return {
    what: "wiser",
    name: before.name,
    troop: before.troop,
    kills: best.kills,
    traits: after.traits.filter((t) => !before.traits.includes(t)),
    ...(rank > rankOf(rules, before.battles) ? { rank } : {}),
  };
}

/**
 * Sends the bands among the squads to a battle. Returns them by id, and their fighters by troop: these do not
 * come out of the nameless army. Null when a band is not at home, or is not what the squad says it is. The
 * player's army must be locked.
 */
export async function takeBands(
  client: PoolClient,
  playerId: string,
  battleId: string,
  squads: SentSquads,
): Promise<{ bands: Map<string, SquadBand>; fighters: Army } | null> {
  const wanted = squads.flatMap((s) => (s.band === undefined ? [] : [{ ...s, band: s.band }]));
  const bands = new Map<string, SquadBand>();
  let fighters: Army = {};
  if (wanted.length === 0) return { bands, fighters };
  const { rows } = await client.query<BandRow>(
    `UPDATE army_bands SET battle_id = $2
     WHERE player_id = $1 AND id = ANY($3::uuid[]) AND battle_id IS NULL AND fallen_at IS NULL RETURNING *`,
    [playerId, battleId, wanted.map((s) => s.band)],
  );
  // The same band twice finds one row for two squads.
  if (rows.length !== wanted.length) return null;
  for (const { band: id, troop, count } of wanted) {
    const row = rows.find((r) => r.id === id);
    if (!row || row.troop !== troop || count < row.fighters) return null;
    bands.set(id, bandInBattle(loadFieldContent().veterans, id, bandOf(row)));
    fighters = addToArmy(fighters, { [troop]: row.fighters });
  }
  return { bands, fighters };
}

const save = (client: PoolClient, id: string, b: Band) =>
  client.query(
    `UPDATE army_bands SET fighters = $2, battles = $3, wins = $4, kills = $5, scars = $6, traits = $7, battle_id = NULL
     WHERE id = $1`,
    [id, b.count, b.battles, b.wins, b.kills, b.scars, JSON.stringify(b.traits)],
  );

/**
 * The battle is over: bands come home changed or are gone, and the squad that has deserved it most gets a name.
 * Returns what is new, and the fighters who live in bands now and so must not be added to the nameless ones.
 */
export async function settleBands(
  client: PoolClient,
  playerId: string,
  battle: { id: string; name: string; won: boolean; squads: readonly Squad[]; returnShare: number },
  troops: FieldContext["troops"],
): Promise<{ news: BandNews[]; inBands: Army }> {
  const { veterans: rules } = loadFieldContent();
  const news: BandNews[] = [];
  let inBands: Army = {};
  const tales = battle.squads.flatMap((squad) => {
    const troop = troops[squad.troop];
    const tale = troop && taleOf(squad, troop, { won: battle.won, returnShare: battle.returnShare });
    return tale && !squad.temporary ? [{ squad, troop, tale }] : [];
  });

  const { rows } = await client.query<BandRow>(
    "SELECT * FROM army_bands WHERE player_id = $1 AND fallen_at IS NULL ORDER BY created_at FOR UPDATE",
    [playerId],
  );
  for (const { squad, tale } of tales) {
    const row = rows.find((r) => r.id === squad.band?.id && r.battle_id === battle.id);
    if (!row) continue;
    const before = bandOf(row);
    const after = bandAfter(rules, before, tale);
    if (!after) {
      // The healed go home, but the band is no more.
      await client.query(
        "UPDATE army_bands SET fighters = 0, battle_id = NULL, fallen_at = now(), fallen_where = $2 WHERE id = $1",
        [row.id, battle.name],
      );
      news.push({ what: "fallen", name: row.name, troop: row.troop, traits: [] });
      continue;
    }
    await save(client, row.id, after);
    inBands = addToArmy(inBands, { [row.troop]: after.count });
    const traits = after.traits.filter((t) => !before.traits.includes(t));
    const rank = rankOf(rules, after.battles);
    const risen = rank > rankOf(rules, before.battles);
    const scar = after.scars > before.scars;
    if (traits.length > 0 || risen || scar) {
      news.push({
        what: "wiser",
        name: row.name,
        troop: row.troop,
        traits,
        ...(risen ? { rank } : {}),
        ...(scar ? { scar } : {}),
      });
    }
  }

  const kept = rows.length - news.filter((n) => n.what === "fallen").length;
  const best = tales
    // Those who go alone have a name of their own already.
    .filter(({ squad, troop, tale }) => !troop.lone && !squad.band && squad.status === "line" && tale.back > 0)
    .map((t) => ({ ...t, glory: glory(rules, t.tale) }))
    .sort((a, b) => b.glory - a.glory)[0];
  if (best && best.glory > 0 && kept < rules.most) {
    const { band, traits } = await nameSquad(client, playerId, battle.id, best);
    inBands = addToArmy(inBands, { [band.troop]: band.count });
    news.unshift({ what: "named", name: band.name, troop: band.troop, traits });
  }
  return { news, inBands };
}

async function nameSquad(
  client: PoolClient,
  playerId: string,
  battleId: string,
  { squad, troop, tale }: { squad: Squad; troop: FieldContext["troops"][string]; tale: SquadTale },
): Promise<{ band: Band; traits: string[] }> {
  const { veterans: rules } = loadFieldContent();
  // Names of the fallen are not given again.
  const { rows } = await client.query<{ name: string }>("SELECT name FROM army_bands WHERE player_id = $1", [playerId]);
  const name = nameBand(
    rules,
    troop.class,
    rows.map((r) => r.name),
    createRng(seedFromString(`band:${battleId}:${squad.id}`)),
  );
  const fresh: Band = { troop: squad.troop, name, count: 0, battles: 0, wins: 0, kills: 0, scars: 0, traits: [] };
  const band = bandAfter(rules, fresh, tale) ?? fresh;
  const id = randomUUID();
  await client.query("INSERT INTO army_bands (id, player_id, troop, name, fighters) VALUES ($1, $2, $3, $4, 0)", [
    id,
    playerId,
    band.troop,
    band.name,
  ]);
  await save(client, id, band);
  return { band, traits: band.traits };
}

/** Bands come home from a friendly battle just as they went; recruits who filled them up go their own way. */
export async function releaseBands(client: PoolClient, playerId: string, battleId: string): Promise<Army> {
  const { rows } = await client.query<Pick<BandRow, "troop" | "fighters">>(
    "UPDATE army_bands SET battle_id = NULL WHERE player_id = $1 AND battle_id = $2 RETURNING troop, fighters",
    [playerId, battleId],
  );
  return rows.reduce<Army>((all, { troop, fighters }) => addToArmy(all, { [troop]: fighters }), {});
}

/** The band breaks up: its fighters go back to the nameless ones. The player's army must be locked. */
export async function breakUp(client: PoolClient, playerId: string, id: string): Promise<Army> {
  const { rows } = await client.query<BandRow>(
    "DELETE FROM army_bands WHERE player_id = $1 AND id = $2 AND battle_id IS NULL AND fallen_at IS NULL RETURNING *",
    [playerId, id],
  );
  const row = rows[0];
  if (!row) throw new ArmyError("not_found", "Такого загону вдома немає.");
  return { [row.troop]: row.fighters };
}
