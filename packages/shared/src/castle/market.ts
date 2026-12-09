import type { Building, ResourceId } from "../content/schemas";
import type { BuildingLevels } from "./buildings";

/** The castle market's rate: the best `exchangeRate` among its buildings at these levels; 0 = no market. */
export function marketRate(all: readonly Building[], levels: BuildingLevels): number {
  let rate = 0;
  for (const building of all) {
    const level = levels[building.id] ?? 0;
    if (level > 0) rate = Math.max(rate, building.levels[level - 1]?.exchangeRate ?? 0);
  }
  return rate;
}

/**
 * How much of `take` the market gives for `amount` of `give`: the gold value given, times the rate,
 * in whole units of `take`, rounded down (the market never pays a fraction).
 */
export function marketQuote(
  values: Partial<Record<ResourceId, number>>,
  rate: number,
  give: ResourceId,
  amount: number,
  take: ResourceId,
): number {
  if (give === take || rate <= 0 || amount <= 0) return 0;
  const from = values[give] ?? 0;
  const to = values[take] ?? 0;
  if (from <= 0 || to <= 0) return 0;
  return Math.floor((amount * from * rate) / to + 1e-9);
}
