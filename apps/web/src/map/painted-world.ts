import type { GeoJSONSource, MapGeoJSONFeature, Map as MapLibreMap } from "maplibre-gl";

/**
 * The «illustrated atlas» look: real OSM data drawn with Codex's painted stamps.
 *
 * Every real building gets a painted house (low ones become cottages, industrial land gets workshops,
 * a real church becomes a chapel), parks and woods get trees, shores get reeds and boats.
 * Stamps sit on a world grid (~6.5 m) and every choice is a hash of the grid cell, so the same street
 * looks the same on every pan, zoom and device.
 *
 * Game things stand in a natural clearing (sawdust, cobbles, grass): houses keep out of it, and only
 * a warm light and a few fireflies give it away.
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

/** Ground the clearing under a thing is painted with: a texture of assets/map/textures. */
export type ClearingGround = "yard" | "road" | "lawn" | "sand";

interface Claim {
  key: string;
  lng: number;
  lat: number;
  ground?: ClearingGround;
}

/** Radius of the clearing a thing stands in, metres. */
const clearingMeters = 13;
const metresBetween = (aLng: number, aLat: number, bLng: number, bLat: number) => {
  const dx = (aLng - bLng) * metresPerDegree * Math.cos((bLat * Math.PI) / 180);
  const dy = (aLat - bLat) * metresPerDegree;
  return Math.hypot(dx, dy);
};
const keyHash = (key: string) => {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (Math.imul(h, 31) + key.charCodeAt(i)) | 0;
  return h;
};

/** An irregular, soft-edged patch of ground around a thing: no frame, it just looks like a clearing. */
function clearingRing(c: Claim): [number, number][] {
  const h = keyHash(c.key);
  const ring: [number, number][] = [];
  const steps = 14;
  for (let k = 0; k <= steps; k++) {
    const a = ((k % steps) / steps) * Math.PI * 2;
    const r = clearingMeters * (0.8 + 0.35 * cellHash(h, k % steps, 7));
    const dx = (Math.cos(a) * r) / (metresPerDegree * Math.cos((c.lat * Math.PI) / 180));
    const dy = (Math.sin(a) * r * 0.85) / metresPerDegree;
    ring.push([c.lng + dx, c.lat + dy]);
  }
  return ring;
}

/** A few fireflies drifting around a thing. */
function fireflies(c: Claim): Feature[] {
  const h = keyHash(c.key);
  return Array.from({ length: 5 }, (_, k) => {
    const a = cellHash(h, k, 8) * Math.PI * 2;
    const r = clearingMeters * (0.25 + 0.55 * cellHash(h, k, 9));
    return {
      type: "Feature" as const,
      properties: { phase: cellHash(h, k, 10) * Math.PI * 2, speed: 0.6 + cellHash(h, k, 11) },
      geometry: {
        type: "Point" as const,
        coordinates: [
          c.lng + (Math.cos(a) * r) / (metresPerDegree * Math.cos((c.lat * Math.PI) / 180)),
          c.lat + (Math.sin(a) * r) / metresPerDegree + 4 / metresPerDegree,
        ] as [number, number],
      },
    };
  });
}

interface Feature {
  type: "Feature";
  properties: Record<string, unknown>;
  geometry: { type: "Point"; coordinates: [number, number] } | { type: "Polygon"; coordinates: [number, number][][] };
}
const collection = (features: Feature[]) => ({ type: "FeatureCollection" as const, features });

export type TimeOfDay = "day" | "dusk" | "night";

/** The phase of the day at a local hour: dusk around sunset and dawn, night in between. */
export function timeOfDayAt(hour: number): TimeOfDay {
  if (hour >= 22 || hour < 5) return "night";
  if (hour >= 18 || hour < 7) return "dusk";
  return "day";
}

/** Evening light: a warm violet veil at dusk, a deep blue one at night. */
const veil: Record<TimeOfDay, { color: string; opacity: number }> = {
  day: { color: "#3a2a58", opacity: 0 },
  dusk: { color: "#4a2f63", opacity: 0.22 },
  night: { color: "#101a3a", opacity: 0.52 },
};

export interface PaintedWorld {
  /** Points of one kind of game thing (objects, castles); each stands in its own clearing. */
  setClaims(group: string, points: Claim[]): void;
  /** Light of the scene; by default it follows the phone's clock. */
  setTimeOfDay(phase: TimeOfDay | "auto"): void;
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

  // Clearings: a soft textured edge under a textured patch, then warm light and fireflies.
  map.addSource("clearings", { type: "geojson", data: collection([]) });
  map.addLayer({
    id: "clearing-edge",
    type: "line",
    source: "clearings",
    paint: {
      "line-pattern": ["concat", "tex-", ["get", "ground"]],
      "line-width": ["interpolate", ["exponential", 2], ["zoom"], 15, 3, 17, 12],
      "line-blur": ["interpolate", ["exponential", 2], ["zoom"], 15, 2, 17, 8],
    },
  });
  map.addLayer({
    id: "clearing",
    type: "fill",
    source: "clearings",
    paint: { "fill-pattern": ["concat", "tex-", ["get", "ground"]], "fill-antialias": false },
  });
  map.addSource("clearing-lights", { type: "geojson", data: collection([]) });
  map.addLayer({
    id: "clearing-light",
    type: "circle",
    source: "clearing-lights",
    paint: {
      "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 15, 8, 17, 34],
      "circle-color": "#ffd27a",
      "circle-blur": 1,
      "circle-opacity": 0.35,
    },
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

  map.addSource("fireflies", { type: "geojson", data: collection([]) });
  map.addLayer({
    id: "fireflies",
    type: "circle",
    source: "fireflies",
    minzoom: 15,
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 15, 1, 18, 2.6],
      "circle-color": "#fff1a8",
      "circle-blur": 0.7,
      "circle-opacity": 0.8,
    },
  });
  // Fireflies blink, each at its own pace. One cheap paint update a few times a second.
  const blink = window.setInterval(() => {
    if (!map.getLayer("fireflies")) return;
    const t = performance.now() / 1000;
    map.setPaintProperty("fireflies", "circle-opacity", [
      "*",
      0.9,
      ["abs", ["sin", ["+", ["get", "phase"], ["*", t, ["get", "speed"]]]]],
    ]);
  }, 120);
  map.on("remove", () => window.clearInterval(blink));

  // Evening: a blue veil over the town; lanterns, windows, clearings and fireflies shine through it.
  map.addSource("night-veil", {
    type: "geojson",
    data: collection([
      {
        type: "Feature",
        properties: {},
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [-180, -85],
              [180, -85],
              [180, 85],
              [-180, 85],
              [-180, -85],
            ],
          ],
        },
      },
    ]),
  });
  map.addLayer({
    id: "night-veil",
    type: "fill",
    source: "night-veil",
    paint: { "fill-color": "#1c2448", "fill-opacity": 0, "fill-opacity-transition": { duration: 1500 } },
  });
  map.addLayer({
    id: "windows",
    type: "circle",
    source: "stamps",
    minzoom: stampsMinZoom,
    filter: ["all", ["==", ["get", "h"], 1], ["<", ["get", "w"], 0.35]],
    layout: { visibility: "none" },
    paint: {
      "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 15.5, 1, 17, 2.4],
      "circle-color": "#ffcf6e",
      "circle-blur": 0.6,
      "circle-translate": [
        "interpolate",
        ["exponential", 2],
        ["zoom"],
        15.5,
        ["literal", [0, -4]],
        17,
        ["literal", [0, -13]],
      ],
    },
  });
  map.addLayer({
    id: "lamp-glow",
    type: "circle",
    source: "stamps",
    minzoom: stampsMinZoom,
    filter: ["==", ["get", "lamp"], 1],
    layout: { visibility: "none" },
    paint: {
      "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 15.5, 5, 17, 20],
      "circle-color": "#ffc861",
      "circle-blur": 1,
      "circle-opacity": 0.55,
      "circle-translate": [
        "interpolate",
        ["exponential", 2],
        ["zoom"],
        15.5,
        ["literal", [0, -3]],
        17,
        ["literal", [0, -11]],
      ],
    },
  });
  for (const id of ["night-veil", "clearing-light", "windows", "lamp-glow", "fireflies"]) map.moveLayer(id);

  let phaseOverride: TimeOfDay | null = null;
  let phase: TimeOfDay | null = null;
  const applyTimeOfDay = () => {
    const next = phaseOverride ?? timeOfDayAt(new Date().getHours());
    if (next === phase || !map.getLayer("night-veil")) return;
    phase = next;
    const lit = next !== "day";
    map.setPaintProperty("night-veil", "fill-color", veil[next].color);
    map.setPaintProperty("night-veil", "fill-opacity", veil[next].opacity);
    map.setLayoutProperty("windows", "visibility", next === "night" ? "visible" : "none");
    map.setLayoutProperty("lamp-glow", "visibility", lit ? "visible" : "none");
    map.setPaintProperty("clearing-light", "circle-opacity", lit ? 0.6 : 0.35);
    map.setLayoutProperty("stamps", "icon-image", [
      "case",
      ["==", ["get", "lamp"], 1],
      lit ? "stamp-lantern-on" : "stamp-lantern-off",
      ["get", "i"],
    ]);
  };
  applyTimeOfDay();
  const clock = window.setInterval(applyTimeOfDay, 60_000);
  map.on("remove", () => window.clearInterval(clock));

  const placed = new Map<string, Feature | null>();
  const specialBuildings = new Set<string | number>();
  const groups = new Map<string, Claim[]>();
  let claims: Claim[] = [];

  const layersAt = (point: { x: number; y: number }, layers: string[]) =>
    map.queryRenderedFeatures([point.x, point.y], { layers });

  /** Houses keep out of clearings; those just south of one are kept further out, their roofs rise into it. */
  const inClearing = (lng: number, lat: number) =>
    claims.some((c) => metresBetween(lng, lat, c.lng, c.lat) < clearingMeters + (lat < c.lat ? 9 : 3));

  const publishClearings = () => {
    (map.getSource("clearings") as GeoJSONSource).setData(
      collection(
        claims.map((c) => ({
          type: "Feature",
          properties: { ground: c.ground ?? "yard" },
          geometry: { type: "Polygon", coordinates: [clearingRing(c)] },
        })),
      ),
    );
    (map.getSource("clearing-lights") as GeoJSONSource).setData(
      collection(
        claims.map((c) => ({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [c.lng, c.lat] },
        })),
      ),
    );
    (map.getSource("fireflies") as GeoJSONSource).setData(collection(claims.flatMap(fireflies)));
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

  /** A street or footpath within a few metres: lanterns stand at the side, never on the way. */
  const nearRoad = (lng: number, lat: number) => {
    const e = 4 / metresPerDegree;
    return [
      [e, 0],
      [-e, 0],
      [0, e],
      [0, -e],
    ].some(([dx = 0, dy = 0]) => layersAt(map.project([lng + dx, lat + dy]), ["road", "path"]).length > 0);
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
    if (inClearing(lng, lat) || hits.has("road")) return null;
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
    if (!id && !hits.has("water") && !hits.has("wood") && !hits.has("path") && r2 < 0.34 && nearRoad(lng, lat)) {
      // Roadside life: mostly lanterns, now and then townsfolk or a cart.
      const lamp = r2 < 0.26;
      return {
        type: "Feature",
        properties: lamp
          ? { i: "stamp-lantern-off", lamp: 1, s: 0.42 }
          : { i: `stamp-${pick(["townsfolk", "cart", "townsfolk"], r)}`, s: 0.36 },
        geometry: { type: "Point", coordinates: [lng, lat] },
      };
    }
    if (!id) return null;
    return {
      type: "Feature",
      properties: {
        i: `stamp-${id}`,
        s: size * (0.9 + r2 * 0.2),
        h: id.startsWith("h") ? 1 : 0,
        w: cellHash(i, j, 5),
      },
      geometry: { type: "Point", coordinates: [lng, lat] },
    };
  };

  const place = () => {
    if (map.getZoom() < stampsMinZoom) return;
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
    setTimeOfDay(next) {
      phaseOverride = next === "auto" ? null : next;
      phase = null;
      applyTimeOfDay();
    },
    setClaims(group, points) {
      groups.set(
        group,
        points.map((p) => ({ ...p, key: `${group}:${p.key}` })),
      );
      claims = [...groups.values()].flat();
      publishClearings();
      // Clearings changed: houses already placed inside one go, empty cells are decided again.
      for (const [key, f] of placed) {
        if (f === null) placed.delete(key);
        else if (f.geometry.type === "Point" && inClearing(f.geometry.coordinates[0], f.geometry.coordinates[1]))
          placed.set(key, null);
      }
      publish();
      schedule();
    },
  };
  worlds.set(map, world);
  return world;
}
