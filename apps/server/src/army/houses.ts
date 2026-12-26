import {
  type Army,
  type ArmyView,
  addToArmy,
  blueprintOffers,
  dwellingCost,
  firstOfNation,
  gathering,
  hasMaster,
  isKnown,
  masterAtDoor,
  newDwelling,
  type OwnHouses,
  placesAt,
  raiseDwelling,
  roomFor,
  settle,
  standingHouses,
  type TroopDwelling,
  takeFromArmy,
  takeFromDwelling,
  type WalletChanges,
  wakeDwelling,
} from "@atlas/shared";
import { workingLevels } from "../castle/healing";
import { gameNow } from "../clock";
import { type Pool, type PoolClient, withTransaction } from "../db/pool";
import { changeWalletInTransaction, InsufficientResourcesError } from "../economy/wallet";
import { loadFieldContent } from "../field/content";
import { ArmyError } from "./errors";
import { readHouses, writeHouse } from "./estate";
import { gameSources } from "./forge";
import { type ArmyRow, fightersAway, getArmy, lockArmy, saveArmy, standing } from "./service";

/** What a player does with the houses of fighters: builds, raises, takes out the fighters, moves to the archive. */

async function someHouse(client: PoolClient, row: ArmyRow, houses: OwnHouses, id: string): Promise<TroopDwelling> {
  const found = (await gameSources(client)).dwellings.find((d) => d.id === id);
  if (!found || (found.nation !== row.nation && !isKnown(found, row, houses)))
    throw new ArmyError("unknown_dwelling", "Такої будівлі ти ще не знаєш.");
  return found;
}

/** There is a place for one more house in the castle, or for the one that comes instead of another. */
async function freePlace(client: PoolClient, playerId: string, houses: OwnHouses, now: number): Promise<boolean> {
  const { estate } = loadFieldContent();
  const levels = await workingLevels(client, playerId, now);
  return standingHouses(houses) < placesAt(estate, levels[estate.building] ?? 0);
}

const noPlace = () =>
  new ArmyError("no_place", "Усі місця під будівлі зайняті. Прибери якусь в архів або підніми ратушу.");

/**
 * Builds a building or raises it by one level. `toLevel` is what the player saw on the button: a second tap
 * on the same button changes nothing and costs nothing.
 */
export async function raiseOwnDwelling(
  pool: Pool,
  playerId: string,
  id: string,
  toLevel: number,
  now = gameNow(),
): Promise<ArmyView> {
  await withTransaction(pool, async (client) => {
    const row = await lockArmy(client, playerId);
    const houses = await readHouses(client, playerId);
    const dwelling = await someHouse(client, row, houses, id);
    if (!isKnown(dwelling, row, houses)) {
      throw new ArmyError("needs_card", "Для цієї будівлі потрібне креслення. Його знаходять у битвах.");
    }
    const house = houses.get(id);
    const level = house?.level ?? 0;
    if (toLevel <= level) return;
    const { dwellings } = await gameSources(client);
    const first = dwelling.nation === row.nation && firstOfNation(dwellings, row, houses);
    const cost = dwellingCost(dwelling, level, first);
    if (!cost || toLevel !== level + 1) throw new ArmyError("max_level", "Вище вже не збудувати.");
    if (house && house.archivedAt !== null)
      throw new ArmyError("archived", "Ця будівля в архіві. Спершу постав її в замку.");
    if (!house && !(await freePlace(client, playerId, houses, now))) throw noPlace();
    const debit = Object.fromEntries(
      Object.entries(cost).flatMap(([resource, n]) => (n && n > 0 ? [[resource, -n]] : [])),
    ) as WalletChanges;
    if (Object.keys(debit).length > 0) {
      try {
        await changeWalletInTransaction(client, playerId, debit, {
          reason: "building",
          ref: `dwelling:${id}:${toLevel}`,
          idempotencyKey: `dwelling:${id}:${toLevel}`,
        });
      } catch (error) {
        if (error instanceof InsufficientResourcesError) {
          throw new ArmyError("insufficient_resources", "Не вистачає ресурсів.", { missing: error.missing });
        }
        throw error;
      }
    }
    const next = house ? raiseDwelling(dwelling, gathering(dwelling, house, now), now) : newDwelling(dwelling, now);
    await writeHouse(client, playerId, id, { ...next, archivedAt: null });
  });
  return getArmy(pool, playerId, now);
}

/** Everybody who has gathered in a building goes to the player's army. */
export async function takeFighters(
  pool: Pool,
  playerId: string,
  id: string,
  now = gameNow(),
): Promise<{ taken: Army; army: ArmyView }> {
  const taken = await withTransaction(pool, async (client) => {
    const row = await lockArmy(client, playerId);
    const houses = await readHouses(client, playerId);
    const dwelling = await someHouse(client, row, houses, id);
    const house = houses.get(id);
    if (!house) throw new ArmyError("not_built", "Спершу збудуй цю будівлю.");
    if (house.archivedAt !== null) throw new ArmyError("archived", "Ця будівля в архіві. Спершу постав її в замку.");
    const { holdings, muster } = await standing(client, row, now);
    let here = { slots: holdings, army: row.army };
    let refused = false;
    /** As many of them as there is room for come in. */
    const letIn = (troop: string, ready: number): number => {
      const count = Math.min(ready, roomFor(here.slots, troop, muster));
      if (count < ready && count === 0) refused = true;
      const army = addToArmy(here.army, { [troop]: count });
      here = { army, slots: settle(here.slots, { ...muster, army }).holdings };
      return count;
    };
    const result = takeFromDwelling(dwelling, gathering(dwelling, house, now), now, letIn);
    const have = hasMaster(dwelling, row.army, await fightersAway(client, playerId));
    const master = masterAtDoor(dwelling, house.level, have);
    if (master && master.ready > 0 && letIn(master.troop, 1) > 0) result.taken[master.troop] = 1;
    if (refused && Object.keys(result.taken).length === 0) {
      throw new ArmyError("no_room", "Немає вільного місця: у «Війську» переклади загони або відпусти когось.");
    }
    await writeHouse(client, playerId, id, { ...result.state, archivedAt: null });
    if (Object.keys(result.taken).length > 0) await saveArmy(client, playerId, addToArmy(row.army, result.taken));
    return result.taken;
  });
  return { taken, army: await getArmy(pool, playerId, now) };
}

/**
 * A house goes to the archive, or from there to a place in the castle; `instead` leaves its place for it at the same
 * moment. It costs nothing: in the archive nobody comes, and whoever has gathered waits there.
 */
export async function moveHouse(
  pool: Pool,
  playerId: string,
  id: string,
  { stands, instead }: { stands: boolean; instead?: string | undefined },
  now = gameNow(),
): Promise<ArmyView> {
  await withTransaction(pool, async (client) => {
    await lockArmy(client, playerId);
    const houses = new Map(await readHouses(client, playerId));
    const put = async (house: string, there: boolean) => {
      const h = houses.get(house);
      if (!h) throw new ArmyError("not_built", "Спершу збудуй цю будівлю.");
      if ((h.archivedAt === null) === there) return;
      if (there && !(await freePlace(client, playerId, houses, now))) throw noPlace();
      const next =
        h.archivedAt === null ? { ...h, archivedAt: now } : { ...wakeDwelling(h, h.archivedAt, now), archivedAt: null };
      houses.set(house, next);
      await writeHouse(client, playerId, house, next);
    };
    if (stands && instead !== undefined && instead !== id) await put(instead, false);
    await put(id, stands);
  });
  return getArmy(pool, playerId, now);
}

/** Fighters of one kind stay for good in the house they will build: it takes a full squad, and gives its blueprint. */
export async function makeBlueprint(
  pool: Pool,
  playerId: string,
  troop: string,
  now = gameNow(),
): Promise<{ dwelling: string; army: ArmyView }> {
  const dwelling = await withTransaction(pool, async (client) => {
    const row = await lockArmy(client, playerId);
    const houses = await readHouses(client, playerId);
    const { dwellings, troops } = await gameSources(client);
    const known = new Set(dwellings.filter((d) => isKnown(d, row, houses)).map((d) => d.id));
    const offer = blueprintOffers(row.army, dwellings, known, troops, loadFieldContent().estate).find(
      (o) => o.troop === troop,
    );
    if (!offer)
      throw new ArmyError("known", "Для них креслення не зробити: їхню будівлю вже знаєш або вдома їх немає.");
    const rest = takeFromArmy(row.army, { [troop]: offer.need });
    if (!rest) throw new ArmyError("too_few", `Потрібен повний загін: ${offer.need}. Поки що вдома ${offer.have}.`);
    await learnHouse(client, row, offer.dwelling);
    await saveArmy(client, playerId, rest);
    return offer.dwelling;
  });
  return { dwelling, army: await getArmy(pool, playerId, now) };
}

/** The blueprint of a house is the player's now. The army must be locked. */
export async function learnHouse(client: PoolClient, row: ArmyRow, id: string): Promise<void> {
  if (row.cards.includes(id)) return;
  row.cards = [...row.cards, id];
  await client.query("UPDATE army_players SET cards = $2 WHERE player_id = $1", [
    row.player_id,
    JSON.stringify(row.cards),
  ]);
}

/**
 * A house comes to the player already built: it takes a free place, or lies down in the archive. The army must be
 * locked. Tells whether it stands.
 */
export async function giveHouse(
  client: PoolClient,
  row: ArmyRow,
  houses: OwnHouses,
  dwelling: TroopDwelling,
  now: number,
): Promise<boolean> {
  const stands = await freePlace(client, row.player_id, houses, now);
  await learnHouse(client, row, dwelling.id);
  await writeHouse(client, row.player_id, dwelling.id, {
    ...newDwelling(dwelling, now),
    archivedAt: stands ? null : now,
  });
  return stands;
}
