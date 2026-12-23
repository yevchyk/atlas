import {
  cellOf,
  cellSteps,
  distanceMeters,
  type LatLng,
  type NearbyObjectView,
  type PublicCastleView,
  type WildView,
} from "@atlas/shared";
import timing from "../../../../content/battle/timing.json";
import castleRules from "../../../../content/castle/rules.json";

/** Something around the player worth walking to: fighters who wait, a lair, a castle. */
export interface Around {
  key: string;
  kind: "band" | "lair" | "castle";
  title: string;
  /** Picture: a troop's card, or a building. */
  picture: { card: string } | { building: string };
  at: LatLng;
  metres: number;
  /** How many fighters wait, or how strong the lair is. */
  mark: string;
  /** Close enough to act now. */
  open: boolean;
  mine: boolean;
  /** Where the button leads; bands are called on the spot instead. */
  href: string | null;
  band: { cell: string; name: string; troop: string } | null;
}

const lairNames = ["Мале лігво", "Лігво", "Велике лігво"];
/** What the picture of a lair promises: the stronger, the larger the beast. */
const lairFaces = ["wolf", "bear", "moss-sentinel"];

function besideCell(from: LatLng, to: LatLng): boolean {
  try {
    return cellSteps(cellOf(from), cellOf(to)) <= timing.startMaxCellSteps;
  } catch {
    // Too far even to measure in cells.
    return false;
  }
}

/** Everything around in one row: first what can be done right here, then the rest by the way to it. The server checks every distance again. */
export function around(
  position: LatLng,
  wild: WildView | null,
  objects: readonly NearbyObjectView[],
  castles: readonly PublicCastleView[],
): Around[] {
  const bands = (wild?.bands ?? []).map<Around>((b) => ({
    key: `band:${b.cell}`,
    kind: "band",
    title: b.name,
    picture: { card: b.troop },
    at: b.at,
    metres: distanceMeters(position, b.at),
    mark: `+${b.count}`,
    open: b.steps <= (wild?.takeSteps ?? 0),
    mine: false,
    href: null,
    band: { cell: b.cell, name: b.name, troop: b.troop },
  }));
  const lairs = objects
    .filter((o) => o.kind === "lair")
    .map<Around>((o) => ({
      key: `lair:${o.id}`,
      kind: "lair",
      title: lairNames[o.level - 1] ?? (lairNames.at(-1) as string),
      picture: { card: lairFaces[o.level - 1] ?? (lairFaces.at(-1) as string) },
      at: { lat: o.lat, lng: o.lng },
      metres: distanceMeters(position, o),
      mark: "I".repeat(Math.min(3, o.level)),
      open: besideCell(position, o),
      mine: false,
      href: `#/battles/lair/${encodeURIComponent(o.id)}`,
      band: null,
    }));
  const keeps = castles.map<Around>((c) => ({
    key: `castle:${c.id}`,
    kind: "castle",
    title: c.mine ? "Твій замок" : c.ownerName,
    picture: { building: "hrydnytsia" },
    at: { lat: c.lat, lng: c.lng },
    metres: c.distance,
    mark: "",
    open: c.mine || c.distance <= castleRules.siege.radiusMeters,
    mine: c.mine,
    href: c.mine ? "#/battles/fort" : `#/battles/castle/${c.id}`,
    band: null,
  }));
  return [...bands, ...lairs, ...keeps].sort((a, b) => Number(b.open) - Number(a.open) || a.metres - b.metres);
}
