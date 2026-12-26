import { distanceMeters, type LatLng, type MapPoint, type Sight, sightsOf } from "@atlas/shared";
import type { ExpressionSpecification, GeoJSONSource, MapLayerMouseEvent, Map as MapLibreMap } from "maplibre-gl";
import rules from "../../../../content/world/landmarks.json";
import { dayOf } from "../location/walked";
import { inCircle } from "./reach";

/**
 * Real sights of the city: museums, theatres, monuments. They are read from the streets of the map on the phone,
 * and the stamps for visiting them stay on the phone: the server never learns where a player has been.
 */
export type Landmark = Sight;

export interface Stamp {
  id: string;
  name: string;
  kind: string;
  day: string;
}

const ranks = new Map(rules.kinds.map((k) => [k.id, k.rank]));
/** How far a sight is seen: 3 for a castle, 0 for a little figure on a corner. */
export const rankOf = (kind: string): number => ranks.get(kind) ?? 0;

/** Sights among the points of the map. */
export const landmarksOf = (points: readonly MapPoint[]): Landmark[] => sightsOf(points, rules);

/** The sights in the part of the city the phone has loaded. */
export function readLandmarks(map: MapLibreMap): Landmark[] {
  const source = Object.entries(map.getStyle().sources).find(([, s]) => s.type === "vector")?.[0];
  return source ? landmarksOf(map.querySourceFeatures(source, { sourceLayer: "poi" }) as unknown as MapPoint[]) : [];
}

/** So close to each other two sights of one name are the same one, metres. */
const SAME = 25;

/** What has come into sight joins what was seen before. Seen from higher up, the map puts a sight a step aside. */
export function joined(old: readonly Landmark[], seen: readonly Landmark[]): readonly Landmark[] {
  const known = new Map<string, Landmark[]>();
  for (const l of old) known.set(l.name, [...(known.get(l.name) ?? []), l]);
  const more = seen.filter((l) => !known.get(l.name)?.some((o) => distanceMeters(o.at, l.at) < SAME));
  return more.length === 0 ? old : [...old, ...more];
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

/** Tells which sights are under a finger, the upper one first, unless something of the game stands over them. */
export function onLandmark(map: MapLibreMap, touch: (ids: readonly string[]) => void): () => void {
  const click = (event: MapLayerMouseEvent) => {
    const over = map.getLayer("around") ? map.queryRenderedFeatures(event.point, { layers: ["around"] }) : [];
    const ids = [...new Set((event.features ?? []).map((f) => f.properties.id as string))];
    if (ids.length > 0 && over.length === 0) touch(ids);
  };
  map.on("click", [...LAYERS], click);
  return () => {
    map.off("click", [...LAYERS], click);
  };
}

/**
 * Two museums in one house lie on top of each other. A touch takes the one that waits for it; otherwise it turns from
 * the one on the plate (`now`) to the next.
 */
export function underFinger(ids: readonly string[], waiting: ReadonlySet<string>, now: string | null): string | null {
  return ids.find((id) => waiting.has(id)) ?? ids[(ids.indexOf(now ?? "") + 1) % ids.length] ?? null;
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

/** Sights that carry words on the map: castles their own names, the one that is `named` what it is. */
export const worded = (l: Landmark, named: string | null): boolean => rankOf(l.kind) > 2 || l.id === named;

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
  /** Pennants of those who stand there, by the ids of sights: see `guardCode`. */
  guards: ReadonlyMap<string, string> = new Map(),
): void {
  const have = new Set(stamps.map((s) => s.id));
  const iconOf = (l: Landmark) => {
    const words = rankOf(l.kind) > 2 ? boardOf(l.name.replaceAll("|", " ")) : l.id === named ? "name" : "";
    const state = have.has(l.id) ? "own" : near.has(l.id) ? "near" : "";
    return `seal|${l.kind}|${state}|${guards.get(l.id) ?? ""}${words && `|${words}`}`;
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
