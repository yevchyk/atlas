import {
  cellOf,
  cellSteps,
  distanceMeters,
  type LatLng,
  type NearbyObjectView,
  type OutpostSite,
  type OutpostView,
  type PublicCastleView,
  type WildView,
} from "@atlas/shared";
import timing from "../../../../content/battle/timing.json";
import castleRules from "../../../../content/castle/rules.json";
import chestRules from "../../../../content/world/chests.json";
import outpostRules from "../../../../content/world/outposts.json";
import { placeName } from "./places";

/**
 * Something around the player worth walking to: fighters who wait, a lair, a castle, a chest, an own outpost, the spot
 * for a new one, or a place that gives resources to an outpost near it.
 */
export interface Around {
  key: string;
  kind: "band" | "lair" | "castle" | "chest" | "outpost" | "site" | "place";
  title: string;
  /** Picture: a troop's card, or a building. */
  picture: { card: string } | { building: string } | { place: string };
  at: LatLng;
  metres: number;
  /** How many fighters wait, or how strong the lair is. */
  mark: string;
  /** The beast of the day: worth a long walk. */
  beast?: boolean | undefined;
  /** Close enough to act now. */
  open: boolean;
  mine: boolean;
  /** Where the button leads; bands are called on the spot instead. */
  href: string | null;
  band: { cell: string; name: string; troop: string } | null;
  /** What the panel of the place tells about: an id, and the kind and level of a world object. */
  spot: { id: string; object: string; level: number } | null;
}

/** What stands on the ground, as the server has told it. */
export interface Spotted {
  outposts: readonly OutpostView[];
  site: OutpostSite | null;
  /** Chests that are empty already. */
  opened: ReadonlySet<string>;
}
const nothing: Spotted = { outposts: [], site: null, opened: new Set() };

const stepKinds: Record<string, Around["kind"]> = { lair: "lair", outpost: "site", chest: "chest", wild: "band" };

export function besideCell(from: LatLng, to: LatLng, steps = timing.startMaxCellSteps): boolean {
  try {
    return cellSteps(cellOf(from), cellOf(to)) <= steps;
  } catch {
    // Too far even to measure in cells.
    return false;
  }
}

function insideCell(from: LatLng, cell: string, steps: number): boolean {
  try {
    return cellSteps(cellOf(from), cell) <= steps;
  } catch {
    return false;
  }
}

/** What a step of the first steps is about, when it is done on the map: the closest one. */
export function goalOf(step: string, list: readonly Around[]): Around | null {
  if (step === "beast") return list.find((a) => a.beast) ?? null;
  const kind = stepKinds[step];
  const closest = (kind: Around["kind"] | undefined) =>
    list.filter((a) => a.kind === kind).sort((a, b) => a.metres - b.metres);
  const all = closest(kind);
  // The first lair should be one that can be beaten; an outpost is worth something next to what gives resources.
  if (kind === "lair") return all.find((a) => a.mark === "I") ?? all[0] ?? null;
  return all[0] ?? (kind === "site" ? closest("place")[0] : null) ?? null;
}

/** What the button on a card says when the player is close enough. */
export const verbs: Record<Exclude<Around["kind"], "place">, string> = {
  band: "Покликати",
  lair: "Напасти",
  castle: "Облога",
  chest: "Відкрити",
  outpost: "Забрати",
  site: "Поставити",
};

/**
 * What can be done right here comes first, then the beast of the day: it is far and must not be missed. A spot for
 * an outpost is under the player's feet all the time, so it does not push the rest aside.
 */
const rank = (a: Around): number => (a.kind === "site" ? 1 : a.open ? 3 : a.beast ? 2 : 0);

/** So many plates are enough for a walk; the map shows the rest. */
const SHOWN = 8;

/**
 * The cards under the map: only what the player can do something with. Mills and mines, the own castle (it has a
 * button of its own), castles nobody of this level may besiege, and a second flock of the same crows stay on the map.
 */
export function cardsOf(list: readonly Around[], level: number, picked: string | null): Around[] {
  const troops = new Set<string>();
  return list
    .filter((a) => {
      if (a.key === picked) return true;
      if (a.kind === "place") return false;
      if (a.kind === "castle") return !a.mine && level >= castleRules.siege.minPlayerLevel;
      if (!a.band) return true;
      if (troops.has(a.band.troop)) return false;
      troops.add(a.band.troop);
      return true;
    })
    .filter((a, i) => i < SHOWN || a.key === picked);
}

/** Everything around in one row: first what can be done right here, then the rest by the way to it. The server checks every distance again. */
export function around(
  position: LatLng,
  wild: WildView | null,
  objects: readonly NearbyObjectView[],
  castles: readonly PublicCastleView[],
  { outposts, site, opened }: Spotted = nothing,
): Around[] {
  const bands = (wild?.bands ?? []).map<Around>((b) => ({
    key: `band:${b.cell}`,
    kind: "band",
    title: b.name,
    picture: { card: b.troop },
    at: b.at,
    metres: distanceMeters(position, b.at),
    mark: `+${b.count}`,
    // From where the player stands now, not from where the server has seen them last.
    open:
      distanceMeters(position, b.at) <= (wild?.takeMeters ?? 0) || insideCell(position, b.cell, wild?.takeSteps ?? 0),
    mine: false,
    href: null,
    band: { cell: b.cell, name: b.name, troop: b.troop },
    spot: null,
  }));
  const lairs = objects
    .filter((o) => o.kind === "lair")
    .map<Around>((o) => ({
      key: `lair:${o.id}`,
      kind: "lair",
      title: o.name ?? "Лігво",
      picture: { card: o.face ?? "wolf" },
      at: { lat: o.lat, lng: o.lng },
      metres: distanceMeters(position, o),
      mark: o.beast ? "Звір дня" : "I".repeat(Math.min(3, o.level)),
      beast: o.beast,
      open: besideCell(position, o),
      mine: false,
      href: `#/battles/lair/${encodeURIComponent(o.id)}`,
      band: null,
      spot: null,
    }));
  const keeps = castles.map<Around>((c) => ({
    key: `castle:${c.id}`,
    kind: "castle",
    title: c.mine ? "Твій замок" : c.ownerName,
    picture: { place: c.mine ? "castle" : "castle-foe" },
    at: { lat: c.lat, lng: c.lng },
    metres: c.distance,
    mark: "",
    open: c.mine || c.distance <= castleRules.siege.radiusMeters,
    mine: c.mine,
    href: c.mine ? "#/castle" : `#/battles/castle/${c.id}`,
    band: null,
    spot: null,
  }));
  const things = objects
    .filter((o) => o.kind !== "lair" && !opened.has(o.id))
    .map<Around>((o) => {
      const chest = o.kind === "chest";
      return {
        key: `${chest ? "chest" : "place"}:${o.id}`,
        kind: chest ? "chest" : "place",
        title: placeName(o.kind),
        picture: { place: o.kind },
        at: { lat: o.lat, lng: o.lng },
        metres: distanceMeters(position, o),
        mark: "I".repeat(Math.min(3, o.level)),
        open: chest && besideCell(position, o, chestRules.presence.maxCellSteps),
        mine: false,
        href: null,
        band: null,
        spot: { id: o.id, object: o.kind, level: o.level },
      };
    });
  const posts = outposts.map<Around>((o) => ({
    key: `outpost:${o.id}`,
    kind: "outpost",
    title: placeName("outpost"),
    picture: { place: "outpost" },
    at: { lat: o.lat, lng: o.lng },
    metres: distanceMeters(position, o),
    mark: "",
    open:
      Object.values(o.ready).some((n) => n > 0) && besideCell(position, o, outpostRules.presence.collectMaxCellSteps),
    mine: true,
    href: null,
    band: null,
    spot: { id: o.id, object: "outpost", level: 1 },
  }));
  // A free place is offered only where an outpost would bring something.
  const free: Around[] =
    site && site.problem === null && Object.keys(site.rates).length > 0
      ? [
          {
            key: "site",
            kind: "site",
            title: "Місце для аванпосту",
            picture: { place: "outpost" },
            at: position,
            metres: 0,
            mark: "",
            open: true,
            mine: false,
            href: null,
            band: null,
            spot: { id: "site", object: "outpost", level: 1 },
          },
        ]
      : [];
  return [...bands, ...lairs, ...keeps, ...things, ...posts, ...free].sort(
    (a, b) => rank(b) - rank(a) || a.metres - b.metres,
  );
}
