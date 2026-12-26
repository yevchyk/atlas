import { castleGround, type SiteGround } from "@atlas/battle/field";
import { distanceMeters, type LatLng } from "@atlas/shared";
import { CastleError } from "../castle/errors";
import { castleSites } from "../castle/service";
import type { Pool } from "../db/pool";
import { loadFieldContent } from "./content";
import { FieldError } from "./errors";
import { cutPlace, keptAwayFrom } from "./place";
import type { TileSource } from "./tiles";

/** Players ask about the same few places again while they choose. */
const seen = new Map<string, SiteGround>();
const SEEN = 300;

/**
 * What a castle would be like at a place the game has offered: from which sides an army gets there, and which of them
 * a river shuts. Nothing is kept, the field is cut anew when the castle stands.
 */
export async function siteGround(
  pool: Pool,
  tiles: TileSource,
  playerId: string,
  here: LatLng,
  site: LatLng,
): Promise<SiteGround> {
  let offered: LatLng[];
  try {
    offered = (await castleSites(pool, playerId, here)).sites;
  } catch (error) {
    if (error instanceof CastleError) throw new FieldError("refused", error.message);
    throw error;
  }
  const chosen = offered.find((p) => distanceMeters(p, site) < 1);
  if (!chosen) throw new FieldError("not_found", "Такого місця немає серед запропонованих.");
  const key = `${chosen.lat.toFixed(5)}:${chosen.lng.toFixed(5)}`;
  const known = seen.get(key);
  if (known) return known;
  const { fort } = loadFieldContent();
  let cut: Awaited<ReturnType<typeof cutPlace>>;
  try {
    cut = await cutPlace(tiles, chosen, {
      id: "site",
      name: "Місце для замку",
      zones: (map, spot) => castleGround(map, spot, fort)?.zones ?? null,
      forbidden: keptAwayFrom(pool, fort.beside),
    });
  } catch {
    throw new FieldError("no_ground", "Мапа довкола зараз недоступна.");
  }
  const ground: SiteGround = { ways: (cut && castleGround(cut.map, cut.spot, fort)?.ways) ?? null };
  if (seen.size >= SEEN) seen.clear();
  seen.set(key, ground);
  return ground;
}
