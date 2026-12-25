import { distanceMeters, type LatLng } from "@atlas/shared";
import type { GeoJSONSource, MapLayerMouseEvent, Map as MapLibreMap } from "maplibre-gl";
import rules from "../../../../content/world/landmarks.json";
import { dayOf } from "../location/walked";
import { REACH } from "./reach";

/**
 * Real sights of the city: museums, theatres, monuments. They are read from the streets of the map on the phone,
 * and the stamps for visiting them stay on the phone: the server never learns where a player has been.
 */
export interface Landmark {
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
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Sights among the points of the map. A sight on the edge of two tiles comes twice and counts once. */
export function landmarksOf(points: readonly Poi[]): Landmark[] {
  const found = new Map<string, Landmark>();
  for (const { properties: p, geometry } of points) {
    const kind = kindOf.get(text(p.subclass)) ?? kindOf.get(text(p.class));
    const name = text(p["name:uk"]) || text(p.name);
    if (!kind || name.length < 3 || geometry.type !== "Point") continue;
    // Signs for tourists in English are no names of the city.
    if (!/[а-яіїєґ]/i.test(name)) continue;
    const [lng, lat] = geometry.coordinates as [number, number];
    // Half a street is enough to tell two sights of one name apart.
    const id = `${name}|${lat.toFixed(3)}|${lng.toFixed(3)}`;
    if (!found.has(id)) found.set(id, { id, name, kind, at: { lat, lng } });
  }
  return [...found.values()];
}

/** The sights in the part of the city the phone has loaded. */
export function readLandmarks(map: MapLibreMap): Landmark[] {
  const source = Object.entries(map.getStyle().sources).find(([, s]) => s.type === "vector")?.[0];
  return source ? landmarksOf(map.querySourceFeatures(source, { sourceLayer: "poi" }) as unknown as Poi[]) : [];
}

const LAYER = "landmarks";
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
  map.on("click", LAYER, click);
  return () => {
    map.off("click", LAYER, click);
  };
}

/** The sight a player has come to, when there is no stamp of it yet. */
export function reached(list: readonly Landmark[], here: LatLng, stamps: readonly Stamp[]): Landmark | null {
  const have = new Set(stamps.map((s) => s.id));
  let best: Landmark | null = null;
  let least = REACH;
  for (const place of list) {
    const away = distanceMeters(here, place.at);
    if (away <= least && !have.has(place.id)) {
      least = away;
      best = place;
    }
  }
  return best;
}

export function stamp(place: Landmark, now = Date.now()): Stamp[] {
  const all = [...getStamps(), { id: place.id, name: place.name, kind: place.kind, day: dayOf(now) }];
  try {
    localStorage.setItem(key, JSON.stringify(all));
  } catch {
    // A private window: the stamp lives as long as the page.
  }
  return all;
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

/** Seals over the real sights: plain ones wait, red ones are already in the diary. `named` says what it is. */
export function setLandmarks(
  map: MapLibreMap,
  list: readonly Landmark[],
  stamps: readonly Stamp[],
  named: string | null,
): void {
  const have = new Set(stamps.map((s) => s.id));
  const iconOf = (l: Landmark) => `seal|${l.kind}|${have.has(l.id) ? "own" : ""}${l.id === named ? "|name" : ""}`;
  const data = {
    type: "FeatureCollection" as const,
    features: list.map((l) => ({
      type: "Feature" as const,
      properties: { id: l.id, icon: iconOf(l), order: l.id === named ? 1 : 0 },
      geometry: { type: "Point" as const, coordinates: [l.at.lng, l.at.lat] },
    })),
  };
  const source = map.getSource(LAYER) as GeoJSONSource | undefined;
  if (source) {
    source.setData(data);
    return;
  }
  map.addSource(LAYER, { type: "geojson", data });
  map.addLayer(
    {
      id: LAYER,
      type: "symbol",
      source: LAYER,
      layout: {
        "icon-image": ["get", "icon"],
        "symbol-sort-key": ["get", "order"],
        "icon-allow-overlap": true,
        "icon-anchor": "bottom",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.36, 15, 0.72, 15.6, 0.8, 18, 1.1],
      },
    },
    map.getLayer("around") ? "around" : undefined,
  );
}
