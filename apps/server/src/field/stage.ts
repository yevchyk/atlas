import { type FieldGrid, prepareField, scenarioMap } from "@atlas/battle/field";
import type { FieldMap, FieldScenario } from "@atlas/shared";
import type { Pool, PoolClient } from "../db/pool";
import { FORGOTTEN } from "../location/forget";
import { loadFieldContent } from "./content";
import { FieldError } from "./errors";
import { getPlace } from "./place";

/** The ground a battle is fought on: a ready scenario of the content, or a plan made for a place on the map. */
export interface StageRow {
  id: string;
  scenario: string;
  plan: FieldScenario | null;
  place_id: string | null;
}

export function scenarioOf(row: Pick<StageRow, "scenario" | "plan">): FieldScenario {
  const scenario = row.plan ?? loadFieldContent().scenarios.get(row.scenario);
  if (!scenario) throw new FieldError("unknown_scenario", "Такої битви немає.");
  return scenario;
}

/** The same, for whoever is going to look at the field itself. */
function shownScenario(row: StageRow): FieldScenario {
  const scenario = scenarioOf(row);
  if (scenario.map === FORGOTTEN) throw new FieldError("forgotten", "Цей бій був давно, його поле вже забулося.");
  return scenario;
}

export async function mapOf(db: Pool | PoolClient, row: StageRow): Promise<FieldMap> {
  const scenario = shownScenario(row);
  const map = row.place_id ? (await getPlace(db, row.place_id))?.map : loadFieldContent().maps.get(scenario.map);
  if (!map) throw new Error(`battle ${row.id}: no field "${scenario.map}"`);
  return map;
}

/** Fields never change during a battle, and to prepare one takes a while: the latest ones are kept. */
const KEPT = 40;
const grids = new Map<string, FieldGrid>();

export async function gridOf(db: Pool | PoolClient, row: StageRow): Promise<FieldGrid> {
  const scenario = shownScenario(row);
  const key = row.plan ? row.id : row.scenario;
  let grid = grids.get(key);
  grids.delete(key);
  grid ??= prepareField(scenarioMap(await mapOf(db, row), scenario));
  grids.set(key, grid);
  if (grids.size > KEPT) grids.delete(grids.keys().next().value as string);
  return grid;
}
