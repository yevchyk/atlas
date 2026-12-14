import type { GeoJSONSource, LngLat, MapGeoJSONFeature, Map as MapLibreMap } from "maplibre-gl";

/**
 * The «illustrated atlas» look: real OSM data drawn with Codex's painted stamps.
 *
 * Every real building gets a painted house (low ones become cottages, industrial land gets workshops,
 * a real church becomes a chapel), parks and woods get trees, shores get reeds and boats.
 * Stamps sit on a world grid (~6.5 m) and every choice is a hash of the grid cell, so the same street
 * looks the same on every pan, zoom and device.
 *
 * Game objects claim the building plot they stand on: stamps are cleared there and the plot glows.
 *
 * Relies on layer ids of assets/map/style.json: blocks, park, wood, meadow, water, road, path.
 */

const textureUrls = import.meta.glob<string>("../../../../assets/map/textures/*.png", {
  eager: true,
  query: "?url",
  import: "default",
});
const stampUrls = import.meta.glob<string>("../../../../assets/map/stamps/*.png", {
  eager: true,
  query: "?url",
  import: "default",
});

const fileId = (path: string) => path.slice(path.lastIndexOf("/") + 1, -".png".length);

/** Metres between stamp cells. Rows are 0.82 of that apart and offset by half a cell. */
const cellMeters = 6.5;
const rowFactor = 0.82;
const metresPerDegree = 111_320;
/** Below this zoom houses would be specks: the blocks layer of the style shows the town instead. */
export const stampsMinZoom = 15.5;

const range = (prefix: string, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${String(from + i).padStart(2, "0")}`);
const stamps = {
  town: range("h", 0, 15),
  village: range("h", 16, 23),
  industry: ["h24", "h25", "h26", "h27"],
  church: ["h28", "h29"],
  trees: range("n", 0, 7),
  forest: ["n08", "n09", "n10", "n11", "n12", "n15"],
  parkProps: ["n28", "n29", "n30", "n31"],
  field: ["n24", "n25"],
  shore: ["n16", "n16", "n17", "n18", "n20", "n21", "n22"],
};

/** Deterministic 0..1 from integer cell coordinates. */
export function cellHash(i: number, j: number, salt = 0): number {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(salt, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const pick = <T>(list: readonly T[], r: number): T => list[Math.floor(r * list.length) % list.length] as T;

/** Grid cell (i, j) to its jittered point. Longitude spacing uses the latitude band, so it is stable. */
export function cellPoint(i: number, j: number, latBand: number): [number, number] {
  const dLat = (cellMeters * rowFactor) / metresPerDegree;
  const dLng = cellMeters / (metresPerDegree * Math.cos((latBand * Math.PI) / 180));
  const offset = (j & 1) * 0.5;
  return [(i + offset + (cellHash(i, j, 1) - 0.5) * 0.5) * dLng, (j + (cellHash(i, j, 2) - 0.5) * 0.4) * dLat];
}

interface Claim {
  key: string;
  lng: number;
  lat: number;
}
interface Plot {
  ring: [number, number][];
  /** Stamps are kept out of this box (lng/lat), a bit taller than the plot so roofs do not poke in. */
  box: [number, number, number, number];
}

interface Feature {
  type: "Feature";
  properties: Record<string, unknown>;
  geometry: { type: "Point"; coordinates: [number, number] } | { type: "Polygon"; coordinates: [number, number][][] };
}
const collection = (features: Feature[]) => ({ type: "FeatureCollection" as const, features });

export interface PaintedWorld {
  /** Points of one kind of game thing (objects, castles); each takes the building plot under it. */
  setClaims(group: string, points: Claim[]): void;
}

const worlds = new WeakMap<MapLibreMap, PaintedWorld>();
/** The painted world of a map, once GameMap has added it. */
export const paintedWorldOf = (map: MapLibreMap) => worlds.get(map);

/**
 * Textures named by the style (tex-*) load as soon as tiles ask for them, before the map's load event,
 * so the first frame is already painted. Call right after creating the map.
 */
export function loadTexturesOnDemand(map: MapLibreMap): void {
  map.on("styleimagemissing", ({ id }: { id: string }) => {
    const url = Object.entries(textureUrls).find(([path]) => `tex-${fileId(path)}` === id)?.[1];
    if (!url || map.hasImage(id)) return;
    // A blank stand-in keeps MapLibre from warning while the real texture downloads.
    map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) }, { pixelRatio: 2 });
    map.loadImage(url).then(({ data }) => {
      map.removeImage(id);
      map.addImage(id, data, { pixelRatio: 2 });
    });
  });
}

export async function addPaintedWorld(map: MapLibreMap, sourceId: string): Promise<PaintedWorld> {
  const load = async (id: string, url: string, pixelRatio = 1) => {
    if (map.hasImage(id)) return;
    const { data } = await map.loadImage(url);
    if (!map.hasImage(id)) map.addImage(id, data, { pixelRatio });
  };
  await Promise.all([
    ...Object.entries(textureUrls).map(([path, url]) => load(`tex-${fileId(path)}`, url, 2)),
    ...Object.entries(stampUrls).map(([path, url]) => load(`stamp-${fileId(path)}`, url)),
  ]);

  map.addSource("plots", { type: "geojson", data: collection([]) });
  map.addLayer({
    id: "plot-glow",
    type: "line",
    source: "plots",
    paint: { "line-color": "#fff0c0", "line-width": 18, "line-blur": 14, "line-opacity": 0.75 },
  });
  map.addLayer({ id: "plot", type: "fill", source: "plots", paint: { "fill-pattern": "tex-yard" } });
  map.addLayer({
    id: "plot-light",
    type: "fill",
    source: "plots",
    paint: { "fill-color": "#fff3cf", "fill-opacity": 0.22 },
  });
  map.addLayer({
    id: "plot-edge",
    type: "line",
    source: "plots",
    paint: { "line-color": "#fff6dc", "line-width": 2, "line-blur": 1, "line-opacity": 0.9 },
  });
  map.addSource("stamps", { type: "geojson", data: collection([]) });
  map.addLayer({
    id: "stamps",
    type: "symbol",
    source: "stamps",
    minzoom: stampsMinZoom,
    layout: {
      "icon-image": ["get", "i"],
      "icon-size": [
        "interpolate",
        ["exponential", 2],
        ["zoom"],
        15,
        ["*", ["get", "s"], 0.08],
        17,
        ["*", ["get", "s"], 0.32],
      ],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-anchor": "bottom",
      "symbol-z-order": "viewport-y",
    },
  });

  const placed = new Map<string, Feature | null>();
  const specialBuildings = new Set<string | number>();
  const groups = new Map<string, Claim[]>();
  let claims: Claim[] = [];
  const plots = new Map<string, Plot>();

  const layersAt = (point: { x: number; y: number }, layers: string[]) =>
    map.queryRenderedFeatures([point.x, point.y], { layers });

  /** The building plot a claim stands on, or a small square when it is in the open. */
  const plotFor = (claim: Claim): Plot | null => {
    const { x, y } = map.project([claim.lng, claim.lat]);
    const { clientWidth: w, clientHeight: h } = map.getCanvas();
    if (x < 0 || y < 0 || x > w || y > h) return null;
    let best: { ring: [number, number][]; bb: [number, number, number, number] } | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const f of map.queryRenderedFeatures(
      [
        [x - 40, y - 40],
        [x + 40, y + 40],
      ],
      { layers: ["blocks"] },
    )) {
      const ring = outerRing(f);
      if (!ring) continue;
      const pts = ring.map((c) => map.project(c));
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const bb: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      const bw = bb[2] - bb[0];
      const bh = bb[3] - bb[1];
      if (bw < 30 || bh < 30 || bw > 220 || bh > 220) continue;
      // Only the building the thing stands on (or touches) becomes its plot: the plot must surround it.
      const inside = x > bb[0] - 6 && x < bb[2] + 6 && y > bb[1] - 6 && y < bb[3] + 6;
      if (!inside) continue;
      const d = Math.hypot((bb[0] + bb[2]) / 2 - x, (bb[1] + bb[3]) / 2 - y);
      if (d < bestDistance) {
        bestDistance = d;
        best = { ring, bb };
      }
    }
    const bb: [number, number, number, number] = best?.bb ?? [x - 46, y - 46, x + 46, y + 46];
    const unproject = (px: number, py: number): [number, number] => {
      const l: LngLat = map.unproject([px, py]);
      return [l.lng, l.lat];
    };
    const ring = best?.ring ?? [
      unproject(bb[0], bb[1]),
      unproject(bb[2], bb[1]),
      unproject(bb[2], bb[3]),
      unproject(bb[0], bb[3]),
      unproject(bb[0], bb[1]),
    ];
    const [west, north] = unproject(bb[0] - 14, bb[1] - 6);
    const [east, south] = unproject(bb[2] + 14, bb[3] + 34);
    return { ring, box: [west, south, east, north] };
  };

  const inPlot = (lng: number, lat: number) => {
    for (const { box } of plots.values()) {
      if (lng > box[0] && lng < box[2] && lat > box[1] && lat < box[3]) return true;
    }
    return false;
  };

  const refreshPlots = () => {
    let changed = false;
    for (const claim of claims) {
      if (plots.has(claim.key)) continue;
      const plot = plotFor(claim);
      if (!plot) continue;
      plots.set(claim.key, plot);
      changed = true;
      // Stamps already placed inside the new plot go away.
      for (const [key, f] of placed) {
        if (f?.geometry.type === "Point" && inPlot(f.geometry.coordinates[0] ?? 0, f.geometry.coordinates[1] ?? 0)) {
          placed.set(key, null);
        }
      }
    }
    if (changed) {
      (map.getSource("plots") as GeoJSONSource).setData(
        collection(
          [...plots.values()].map((p) => ({
            type: "Feature",
            properties: {},
            geometry: { type: "Polygon", coordinates: [p.ring] },
          })),
        ),
      );
    }
    return changed;
  };

  const placeChurches = () => {
    for (const poi of map.querySourceFeatures(sourceId, {
      sourceLayer: "poi",
      filter: ["==", ["get", "class"], "place_of_worship"],
    })) {
      if (poi.geometry.type !== "Point") continue;
      const [lng = 0, lat = 0] = poi.geometry.coordinates;
      const building = layersAt(map.project([lng, lat]), ["blocks"])[0];
      if (!building || building.id === undefined || specialBuildings.has(building.id)) continue;
      specialBuildings.add(building.id);
      placed.set(`poi:${building.id}`, {
        type: "Feature",
        properties: { i: `stamp-${pick(stamps.church, cellHash(Number(building.id) | 0, 1))}`, s: 1.5 },
        geometry: { type: "Point", coordinates: [lng, lat] },
      });
    }
  };

  const stampFor = (i: number, j: number, lng: number, lat: number): Feature | null => {
    const point = map.project([lng, lat]);
    const hits = new Map(
      layersAt(point, ["blocks", "park", "wood", "meadow", "water", "road", "path"]).map((f) => [f.layer.id, f]),
    );
    const r = cellHash(i, j, 3);
    const r2 = cellHash(i, j, 4);
    let id: string | null = null;
    let size = 1;
    if (inPlot(lng, lat) || hits.has("road")) return null;
    if (hits.has("water")) {
      const e = (cellMeters * 0.8) / metresPerDegree;
      const nearShore = [
        [0, e],
        [0, -e],
        [e * 1.5, 0],
        [-e * 1.5, 0],
      ].some(([dx = 0, dy = 0]) => layersAt(map.project([lng + dx, lat + dy]), ["water"]).length === 0);
      if (nearShore && r < 0.35) id = pick(stamps.shore, r2);
    } else if (hits.has("blocks")) {
      const building = hits.get("blocks") as MapGeoJSONFeature;
      if (building.id !== undefined && specialBuildings.has(building.id)) return null;
      const landuse = map.queryRenderedFeatures([point.x, point.y]).find((f) => f.sourceLayer === "landuse")
        ?.properties.class;
      const height = Number(building.properties.render_height ?? 9);
      if (landuse === "industrial" || landuse === "railway") id = pick(stamps.industry, r2);
      else if (height < 7) id = pick(stamps.village, r2);
      else id = pick(stamps.town, r2);
      if (height > 20) size = 1.15;
    } else if (hits.has("wood")) {
      if (r < 0.95) id = pick(stamps.forest, r2);
    } else if (hits.has("park")) {
      if (r < 0.55) id = r < 0.04 ? pick(stamps.parkProps, r2) : pick(stamps.trees, r2);
    } else if (hits.has("meadow")) {
      if (r < 0.25) id = r < 0.07 ? pick(stamps.field, r2) : pick(stamps.trees, r2);
    } else if (!hits.has("path") && r < 0.05) {
      id = pick(stamps.trees, r2);
    }
    if (!id) return null;
    return {
      type: "Feature",
      properties: { i: `stamp-${id}`, s: size * (0.9 + r2 * 0.2) },
      geometry: { type: "Point", coordinates: [lng, lat] },
    };
  };

  const place = () => {
    const plotsChanged = refreshPlots();
    if (map.getZoom() < stampsMinZoom) {
      if (plotsChanged) publish();
      return;
    }
    placeChurches();
    const bounds = map.getBounds();
    const latBand = Math.round(bounds.getCenter().lat);
    const dRow = (cellMeters * rowFactor) / metresPerDegree;
    const dLng = cellMeters / (metresPerDegree * Math.cos((latBand * Math.PI) / 180));
    const { clientWidth: w, clientHeight: h } = map.getCanvas();
    for (let j = Math.floor(bounds.getSouth() / dRow) - 2; j <= Math.ceil(bounds.getNorth() / dRow) + 2; j++) {
      for (let i = Math.floor(bounds.getWest() / dLng) - 2; i <= Math.ceil(bounds.getEast() / dLng) + 2; i++) {
        const key = `${latBand}:${i}:${j}`;
        if (placed.has(key)) continue;
        const [lng, lat] = cellPoint(i, j, latBand);
        const p = map.project([lng, lat]);
        // Only decide cells whose ground is on screen (rendered); the rest wait for a later move.
        if (p.x < -30 || p.y < -30 || p.x > w + 30 || p.y > h + 60) continue;
        placed.set(key, stampFor(i, j, lng, lat));
      }
    }
    publish();
  };

  const publish = () => {
    (map.getSource("stamps") as GeoJSONSource).setData(
      collection([...placed.values()].filter((f): f is Feature => f !== null)),
    );
  };

  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    map.once("idle", () => {
      scheduled = false;
      place();
    });
  };
  map.on("moveend", schedule);
  schedule();

  const world: PaintedWorld = {
    setClaims(group, points) {
      groups.set(
        group,
        points.map((p) => ({ ...p, key: `${group}:${p.key}` })),
      );
      claims = [...groups.values()].flat();
      const keys = new Set(claims.map((p) => p.key));
      let removed = false;
      for (const key of plots.keys()) {
        if (!keys.has(key)) {
          plots.delete(key);
          removed = true;
        }
      }
      // A removed claim leaves its plot's cells undecided, so they fill with houses again.
      if (removed) {
        for (const [key, f] of placed) if (f === null) placed.delete(key);
        (map.getSource("plots") as GeoJSONSource).setData(collection([]));
        plots.clear();
      }
      schedule();
    },
  };
  worlds.set(map, world);
  return world;
}

function outerRing(f: MapGeoJSONFeature): [number, number][] | null {
  const g = f.geometry;
  if (g.type === "Polygon") return g.coordinates[0] as [number, number][];
  if (g.type === "MultiPolygon") return (g.coordinates[0]?.[0] as [number, number][]) ?? null;
  return null;
}
