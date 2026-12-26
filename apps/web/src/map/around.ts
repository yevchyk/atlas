import {
  distanceMeters,
  type LatLng,
  type NearbyObjectView,
  type OutpostSite,
  type OutpostView,
  type PublicCastleView,
  type ResourceId,
  type WalletChanges,
  type WildView,
} from "@atlas/shared";
import campaign from "../../../../content/battle/campaign.json";
import chests from "../../../../content/world/chests.json";
import { compass } from "./edge";
import { placeName } from "./places";
import { inCircle } from "./reach";
import { acrossWater, type Water } from "./water";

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
  /** A river lies on the way: it is on the other bank. */
  over?: boolean;
  /** The way to it by the compass: radians by the clock from the north. */
  toward: number;
  /** How many fighters wait, or how strong the lair is. */
  mark: string;
  /** Of a lair: its loot goes by it. */
  level?: number;
  /** The beast of the day: worth a long walk. */
  beast?: boolean | undefined;
  /** Of a castle: its owner. */
  whose?: string;
  /** In the circle, and there is something to do with it now. */
  open: boolean;
  mine: boolean;
  /** What a hand takes at a mill or a fair today; nothing where it has been taken. */
  handful?: WalletChanges | null;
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
  /** Mills and fairs that have given their handful since the server was asked. */
  emptied: ReadonlySet<string>;
}
const nothing: Spotted = { outposts: [], site: null, opened: new Set(), emptied: new Set() };

/** A river makes a way longer: there is a bridge somewhere, and nobody knows how far. Metres. */
const ROUND = 1_000;
/** What comes first of the same kind. */
const byWay = (a: Around, b: Around): number => a.metres + (a.over ? ROUND : 0) - (b.metres + (b.over ? ROUND : 0));

const stepKinds: Record<string, Around["kind"]> = { lair: "lair", outpost: "site", chest: "chest", wild: "band" };

/** What a step of the first steps is about, when it is done on the map: the closest one. */
export function goalOf(step: string, list: readonly Around[]): Around | null {
  if (step === "beast") return list.find((a) => a.beast) ?? null;
  const kind = stepKinds[step];
  const closest = (kind: Around["kind"] | undefined) => list.filter((a) => a.kind === kind).sort(byWay);
  const all = closest(kind);
  // The first lair should be one that can be beaten; an outpost is worth something next to what gives resources.
  if (kind === "lair") return all.find((a) => a.mark === "I") ?? all[0] ?? null;
  return all[0] ?? (kind === "site" ? closest("place")[0] : null) ?? null;
}

/** What may lie in a chest of this level, and what the loot of a lair has for certain, or with luck. */
const inChest = (level = 1): string[] => {
  const lies = chests.levels[level - 1];
  return lies ? ["gold", ...lies.also.map(([what]) => String(what))] : [];
};
const inLair = (level = 1): string[] => Object.keys(campaign.lair.levels[level - 1]?.loot ?? {});
const luck = campaign.lair.extras.flatMap((extra) => Object.keys(extra));

/**
 * Where to look for what a house lacks: the closest mill or mine that still has a handful of it, then a chest or a
 * lair that may have it. Nothing around has it: then the player is told so, and is not sent for nothing.
 */
export function sourceOf(wanted: readonly ResourceId[], list: readonly Around[]): Around | null {
  const near = [...list].sort(byWay);
  const some = (things: readonly string[]) => wanted.some((id) => things.includes(id));
  const lairs = near.filter((a) => a.kind === "lair" && !a.beast);
  return (
    near.find((a) => a.kind === "place" && wanted.some((id) => (a.handful?.[id] ?? 0) > 0)) ??
    near.find((a) => a.kind === "chest" && some(inChest(a.spot?.level))) ??
    lairs.find((a) => some(inLair(a.level))) ??
    (some(luck) ? lairs[0] : undefined) ??
    null
  );
}

/** What the button on a card says when the player is close enough. */
export const verbs: Record<Around["kind"], string> = {
  band: "Покликати",
  lair: "Напасти",
  castle: "У гості",
  chest: "Відкрити",
  outpost: "Забрати",
  site: "Поставити",
  place: "Взяти",
};

/**
 * What can be done right here comes first, then the beast of the day: it is far and must not be missed. A spot for
 * an outpost is under the player's feet all the time and neighbours are at home every day: they push nobody aside.
 */
const rank = (a: Around): number => {
  if (a.kind === "site") return 1;
  if (a.kind === "castle") return 0;
  if (a.open) return a.kind === "place" ? 3 : 4;
  return a.beast ? 2 : 0;
};

/** So many of a kind stand on the map outside of the circle, the nearest ones: more of them would hide the city. */
const NEAREST: Record<Around["kind"], number> = {
  ...{ band: 3, lair: 3, chest: 3, castle: 3, place: 4 },
  ...{ outpost: 9, site: 0 },
};

/** What stands on the map: all that lies in the circle, all that is the player's own, and the nearest of the rest. */
export function signsOf(list: readonly Around[], picked: string | null): Around[] {
  const met: Partial<Record<Around["kind"], number>> = {};
  return [...list]
    .sort((a, b) => a.metres - b.metres)
    .filter((a) => {
      if (a.kind === "site") return false;
      if (a.key === picked || a.mine || a.beast || inCircle(a.metres)) return true;
      const n = (met[a.kind] ?? 0) + 1;
      met[a.kind] = n;
      return n <= NEAREST[a.kind];
    });
}

/** So many plates are enough for a walk; the map shows the rest. */
const SHOWN = 8;

/**
 * The cards under the map: only what the player can do something with. Mills and mines with nothing to take, the own
 * castle (it has a button of its own) and a second flock of the same crows stay on the map.
 */
export function cardsOf(list: readonly Around[], picked: string | null): Around[] {
  const troops = new Set<string>();
  return list
    .filter((a) => {
      if (a.key === picked) return true;
      if (a.kind === "place") return a.open;
      if (a.kind === "castle") return !a.mine;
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
  { outposts, site, opened, emptied }: Spotted = nothing,
  waters: readonly Water[] = [],
): Around[] {
  type Found = Omit<Around, "toward">;
  const bands = (wild?.bands ?? []).map<Found>((b) => ({
    key: `band:${b.cell}`,
    kind: "band",
    title: b.name,
    picture: { card: b.troop },
    at: b.at,
    metres: distanceMeters(position, b.at),
    mark: `+${b.count}`,
    open: inCircle(distanceMeters(position, b.at)),
    mine: false,
    href: null,
    band: { cell: b.cell, name: b.name, troop: b.troop },
    spot: null,
  }));
  const lairs = objects
    .filter((o) => o.kind === "lair")
    .map<Found>((o) => ({
      key: `lair:${o.id}`,
      kind: "lair",
      title: o.name ?? "Лігво",
      picture: { card: o.face ?? "wolf" },
      at: { lat: o.lat, lng: o.lng },
      metres: distanceMeters(position, o),
      mark: o.beast ? "Звір дня" : "I".repeat(Math.min(3, o.level)),
      level: o.level,
      beast: o.beast,
      open: inCircle(distanceMeters(position, o)),
      mine: false,
      href: `#/battles/lair/${encodeURIComponent(o.id)}`,
      band: null,
      spot: null,
    }));
  const keeps = castles.map<Found>((c) => ({
    key: `castle:${c.id}`,
    kind: "castle",
    title: c.name,
    whose: c.mine ? "Твій замок" : c.ownerName,
    picture: { place: c.mine ? "castle" : "castle-foe" },
    at: { lat: c.lat, lng: c.lng },
    metres: c.distance,
    mark: "",
    // Guests are welcome from anywhere.
    open: true,
    mine: c.mine,
    href: c.mine ? "#/castle" : `#/castle/guest/${c.id}`,
    band: null,
    spot: null,
  }));
  const things = objects
    .filter((o) => o.kind !== "lair" && !opened.has(o.id))
    .map<Found>((o) => {
      const chest = o.kind === "chest";
      const handful = emptied.has(o.id) ? null : (o.handful ?? null);
      return {
        key: `${chest ? "chest" : "place"}:${o.id}`,
        kind: chest ? "chest" : "place",
        title: placeName(o.kind),
        picture: { place: o.kind },
        at: { lat: o.lat, lng: o.lng },
        metres: distanceMeters(position, o),
        mark: "I".repeat(Math.min(3, o.level)),
        open: (chest || handful !== null) && inCircle(distanceMeters(position, o)),
        mine: false,
        handful,
        href: null,
        band: null,
        spot: { id: o.id, object: o.kind, level: o.level },
      };
    });
  const posts = outposts.map<Found>((o) => ({
    key: `outpost:${o.id}`,
    kind: "outpost",
    title: placeName("outpost"),
    picture: { place: "outpost" },
    at: { lat: o.lat, lng: o.lng },
    metres: distanceMeters(position, o),
    mark: "",
    open: Object.values(o.ready).some((n) => n > 0) && inCircle(distanceMeters(position, o)),
    mine: true,
    href: null,
    band: null,
    spot: { id: o.id, object: "outpost", level: 1 },
  }));
  // A free place is offered only where an outpost would bring something.
  const free: Found[] =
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
  return [...bands, ...lairs, ...keeps, ...things, ...posts, ...free]
    .map((a) => ({
      ...a,
      toward: compass(position, a.at),
      // Whatever the circle covers can be taken over the water too.
      over: !inCircle(a.metres) && acrossWater(position, a.at, waters),
    }))
    .sort((a, b) => rank(b) - rank(a) || byWay(a, b));
}
