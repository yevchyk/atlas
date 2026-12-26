import { distanceMeters, type LatLng } from "@atlas/shared";
import type { ExpressionSpecification, GeoJSONSource, MapLayerMouseEvent, Map as MapLibreMap } from "maplibre-gl";
import rules from "../../../../content/world/landmarks.json";
import { dayOf } from "../location/walked";
import { inCircle } from "./reach";

/**
 * Real sights of the city: museums, theatres, monuments. They are read from the streets of the map on the phone,
 * and the stamps for visiting them stay on the phone: the server never learns where a player has been.
 */
export interface Landmark {
  /** The name on the map and the place, to half a street. */
  id: string;
  name: string;
  /** What it is: an id from content/world/landmarks.json. */
  kind: string;
  at: LatLng;
}

export interface Stamp {
  id: string;
  name: string;
  kind: string;
  day: string;
}

interface Poi {
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates?: unknown };
}

const kindOf = new Map(rules.kinds.flatMap((k) => k.classes.map((c) => [c, k.id] as const)));
const ranks = new Map(rules.kinds.map((k) => [k.id, k.rank]));
/** How far a sight is seen: 3 for a castle, 0 for a little figure on a corner. */
export const rankOf = (kind: string): number => ranks.get(kind) ?? 0;
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
/** The map calls a castle and the cellar of an old house the same: ruins. The name tells them apart. */
const isStronghold = (name: string): boolean => rules.strongholds.some((word) => name.toLowerCase().includes(word));

/**
 * Whoever drew the map left many poets half declined: "Тарасу Шевченко". A man's surname in -ко follows his name:
 * "Тарасу Шевченку". A woman's stays as it is.
 */
export const declined = (name: string): string =>
  name.replace(
    /((?:^|\s)(?:\p{Lu}[\p{Ll}'’]*(?:[ую]|[оеє]ві)|Миколі|Іллі|Саві|Кузьмі|Луці)(?:\s\p{Lu}[\p{Ll}'’]*ичу)?\s\p{Lu}[\p{Ll}'’]*к)о$/u,
    "$1у",
  );

/** Sights among the points of the map. A sight on the edge of two tiles comes twice and counts once. */
export function landmarksOf(points: readonly Poi[]): Landmark[] {
  const found = new Map<string, Landmark>();
  for (const { properties: p, geometry } of points) {
    const name = text(p["name:uk"]) || text(p.name);
    const plain = kindOf.get(text(p.subclass)) ?? kindOf.get(text(p.class));
    const kind = plain === "ruins" && isStronghold(name) ? "castle" : plain;
    if (!kind || name.length < 3 || geometry.type !== "Point") continue;
    if (rules.never.some((word) => name.includes(word))) continue;
    // Signs for tourists in English are no names of the city.
    if (!/[а-яіїєґ]/i.test(name)) continue;
    const [lng, lat] = geometry.coordinates as [number, number];
    // Half a street is enough to tell two sights of one name apart.
    const id = `${name}|${lat.toFixed(3)}|${lng.toFixed(3)}`;
    if (!found.has(id)) found.set(id, { id, name: declined(name), kind, at: { lat, lng } });
  }
  return [...found.values()];
}

/** The sights in the part of the city the phone has loaded. */
export function readLandmarks(map: MapLibreMap): Landmark[] {
  const source = Object.entries(map.getStyle().sources).find(([, s]) => s.type === "vector")?.[0];
  return source ? landmarksOf(map.querySourceFeatures(source, { sourceLayer: "poi" }) as unknown as Poi[]) : [];
}

const SOURCE = "landmarks";
const [SMALL, GREAT] = ["landmarks-small", "landmarks"];
const LAYERS = [SMALL, GREAT] as const;
const key = "atlas.stamps";

export function getStamps(): Stamp[] {
  try {
    const known: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(known) ? (known as Stamp[]) : [];
  } catch {
    return [];
  }
}

/** Tells which sight was touched, unless something of the game stands over it. */
export function onLandmark(map: MapLibreMap, touch: (id: string) => void): () => void {
  const click = (event: MapLayerMouseEvent) => {
    const over = map.getLayer("around") ? map.queryRenderedFeatures(event.point, { layers: ["around"] }) : [];
    const id = event.features?.[0]?.properties.id as string | undefined;
    if (id && over.length === 0) touch(id);
  };
  map.on("click", [...LAYERS], click);
  return () => {
    map.off("click", [...LAYERS], click);
  };
}

/** The sights a player has come to and has no stamps of yet, the greatest first, then the closest. */
export function reached(list: readonly Landmark[], here: LatLng, stamps: readonly Stamp[]): Landmark[] {
  const have = new Set(stamps.map((s) => s.id));
  return list
    .map((place) => ({ place, away: distanceMeters(here, place.at) }))
    .filter(({ place, away }) => inCircle(away) && !have.has(place.id))
    .sort((a, b) => rankOf(b.place.kind) - rankOf(a.place.kind) || a.away - b.away)
    .map(({ place }) => place);
}

/** Puts stamps into the diary; the first of the places comes on top of the page. */
export function stamp(places: readonly Landmark[], now = Date.now()): Stamp[] {
  const day = dayOf(now);
  const all = [...getStamps(), ...places.map(({ id, name, kind }) => ({ id, name, kind, day })).reverse()];
  try {
    localStorage.setItem(key, JSON.stringify(all));
  } catch {
    // A private window: the stamp lives as long as the page.
  }
  return all;
}

/** The sight behind a stamp of the diary. */
export function placeOf({ id, name, kind }: Stamp): Landmark {
  const [lat = 0, lng = 0] = id.split("|").slice(-2).map(Number);
  return { id, name, kind, at: { lat, lng } };
}

/** How the city calls somebody with so many stamps, and how many the next name takes. */
export function titleOf(stamps: number): { name: string | null; next: number | null } {
  const reachedTitles = rules.titles.filter((t) => stamps >= t.stamps);
  return {
    name: reachedTitles.at(-1)?.name ?? null,
    next: rules.titles.find((t) => stamps < t.stamps)?.stamps ?? null,
  };
}

/** The next name the city has for a walker, and how many stamps are missing. */
export function nextTitle(stamps: number): { name: string; more: number } | null {
  const title = rules.titles.find((t) => stamps < t.stamps);
  return title ? { name: title.name, more: title.stamps - stamps } : null;
}

/** A line for the page of the diary: sights of one kind say different things one after another. */
export function lineOf(place: Pick<Landmark, "id" | "kind">, stamps: readonly Stamp[]): string {
  const lines = rules.kinds.find((k) => k.id === place.kind)?.lines ?? [];
  const n = stamps.filter((s) => s.kind === place.kind && s.id !== place.id).length;
  return lines[n % Math.max(1, lines.length)] ?? "";
}

/** So much of its place a seal takes, by rank; the closest one is never small. */
const sizes = [0.74, 0.94, 1.12, 1.62];
/** Words on a little board are short: the end of a long name is on the plate. */
const boardOf = (name: string) => (name.length <= 24 ? name : `${name.slice(0, 22).replace(/[\s,.«(-]+\S*$/, "")}…`);

/**
 * Seals over the real sights: plain ones wait, those in the circle (`near`) glow, red ones are already in the diary.
 * Castles carry their own names, `named` says what it is, and the small stuff makes room for the rest.
 */
export function setLandmarks(
  map: MapLibreMap,
  list: readonly Landmark[],
  stamps: readonly Stamp[],
  named: string | null,
  near: ReadonlySet<string>,
): void {
  const have = new Set(stamps.map((s) => s.id));
  const iconOf = (l: Landmark) => {
    const words = rankOf(l.kind) > 2 ? boardOf(l.name.replaceAll("|", " ")) : l.id === named ? "name" : "";
    return `seal|${l.kind}|${have.has(l.id) ? "own" : near.has(l.id) ? "near" : ""}${words && `|${words}`}`;
  };
  const data = {
    type: "FeatureCollection" as const,
    features: list.map((l) => {
      const rank = rankOf(l.kind);
      const chosen = l.id === named;
      return {
        type: "Feature" as const,
        properties: {
          id: l.id,
          icon: iconOf(l),
          size: Math.max(sizes[rank] ?? 1, chosen || near.has(l.id) ? 1 : 0),
          order: chosen ? 9 : near.has(l.id) ? 5 + rank : rank,
          great: chosen || near.has(l.id) || rank > 1,
        },
        geometry: { type: "Point" as const, coordinates: [l.at.lng, l.at.lat] },
      };
    }),
  };
  const source = map.getSource(SOURCE) as GeoJSONSource | undefined;
  if (source) {
    source.setData(data);
    return;
  }
  map.addSource(SOURCE, { type: "geojson", data });
  const over = map.getLayer("around") ? "around" : undefined;
  const sized = (k: number): ExpressionSpecification => ["*", k, ["get", "size"]];
  for (const id of LAYERS) {
    map.addLayer(
      {
        id,
        type: "symbol",
        source: SOURCE,
        filter: ["==", ["get", "great"], id === GREAT],
        layout: {
          "icon-image": ["get", "icon"],
          "icon-allow-overlap": id === GREAT,
          "icon-ignore-placement": false,
          "icon-anchor": "bottom",
          // Where seals may cover each other the later one lies above; where they may not, the first one stays.
          "symbol-sort-key": id === GREAT ? ["get", "order"] : ["-", 0, ["get", "order"]],
          "icon-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            12,
            sized(0.36),
            15,
            sized(0.72),
            15.6,
            sized(0.8),
            18,
            sized(1.1),
          ],
        },
      },
      over,
    );
  }
}
