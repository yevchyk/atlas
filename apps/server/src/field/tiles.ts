import { clipRing, type LatLng, type LngLat, type MapPoint, type PlaceArea, type PlaceFeatures } from "@atlas/shared";
import { VectorTile, type VectorTileFeature } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

/**
 * What stands at a place, taken from the same map tiles the phone draws the map from (the OpenMapTiles
 * schema). A tile is about 1.5 km wide, so its address says nothing about a player.
 */
export const TILE_ZOOM = 14;
export const TILE_CREDIT = "© OpenStreetMap contributors, OpenMapTiles";

export interface TileAddress {
  z: number;
  x: number;
  y: number;
}
/** Gives the bytes of a tile, or null when there is nothing at that address. */
export type TileSource = (tile: TileAddress) => Promise<Uint8Array | null>;

const across = 2 ** TILE_ZOOM;
const tileX = (lng: number) => ((lng + 180) / 360) * across;
const tileY = (lat: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * across;

/** The tiles that cover a square of `reach` metres to every side of a point. */
export function tilesAround({ lat, lng }: LatLng, reach: number): TileAddress[] {
  const dLat = reach / 111_000;
  const dLng = dLat / Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  const tiles: TileAddress[] = [];
  for (let y = Math.floor(tileY(lat + dLat)); y <= Math.floor(tileY(lat - dLat)); y++) {
    for (let x = Math.floor(tileX(lng - dLng)); x <= Math.floor(tileX(lng + dLng)); x++) {
      tiles.push({ z: TILE_ZOOM, x: ((x % across) + across) % across, y });
    }
  }
  return tiles;
}

/** Fetches tiles from a TileJSON address (OpenFreeMap by default) and remembers where its tiles are for a day. */
export function httpTiles(tileJson: string, timeoutMs = 8000): TileSource {
  let known: { template: string; until: number } | null = null;
  const get = async (url: string) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (response.status === 404 || response.status === 204) return null;
    if (!response.ok) throw new Error(`${new URL(url).hostname} answered ${response.status}`);
    return response;
  };
  return async ({ z, x, y }) => {
    if (!known || known.until < Date.now()) {
      const about = (await (await get(tileJson))?.json()) as { tiles?: string[] } | undefined;
      const template = about?.tiles?.[0];
      if (!template) throw new Error("the map service gave no address of its tiles");
      known = { template, until: Date.now() + 86_400_000 };
    }
    const url = known.template.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
    const response = await get(url);
    return response ? new Uint8Array(await response.arrayBuffer()) : null;
  };
}

/** Centimetres. Narrow ones are lanes: an army walks there, but not faster. */
const widths: Record<string, number> = {
  motorway: 1400,
  trunk: 1300,
  primary: 1100,
  secondary: 1000,
  tertiary: 850,
  minor: 700,
  pedestrian: 700,
  service: 450,
  track: 300,
};
const parkGrass = new Set(["park", "garden", "scrub", "village_green", "recreation_ground", "golf_course"]);
const sacred = new Set(["cemetery", "military"]);

export interface Surroundings extends PlaceFeatures {
  /** Cemeteries and military grounds: no battle comes near them. */
  forbidden: PlaceArea[];
  names: {
    streets: Array<{ name: string; line: readonly LngLat[] }>;
    /** The nearest town first. */
    towns: Array<{ name: string; at: LngLat; rank: number }>;
  };
}

const text = (f: VectorTileFeature, key: string): string => {
  const value = f.properties[key];
  return typeof value === "string" ? value : "";
};
const nameOf = (f: VectorTileFeature): string => text(f, "name:uk") || text(f, "name");

/** Museums, shops and everything else that is one point of a tile, as the phone reads it. */
export function pointsOf({ x, y, z }: TileAddress, data: Uint8Array): MapPoint[] {
  const layer = new VectorTile(new PbfReader(data)).layers.poi;
  return Array.from({ length: layer?.length ?? 0 }, (_, i) => layer?.feature(i).toGeoJSON(x, y, z) as MapPoint);
}

/** Reads the tiles of one place into shapes the field cutter understands. */
export function readTiles(tiles: ReadonlyArray<{ at: TileAddress; data: Uint8Array }>): Surroundings {
  const found = {
    buildings: [] as Array<PlaceFeatures["buildings"][number]>,
    streets: [] as Array<PlaceFeatures["streets"][number]>,
    water: [] as PlaceArea[],
    parks: [] as PlaceArea[],
    squares: [] as PlaceArea[],
    trees: [] as LngLat[],
    forbidden: [] as PlaceArea[],
    names: { streets: [], towns: [] } as Surroundings["names"],
  };
  for (const { at, data } of tiles) {
    const { layers } = new VectorTile(new PbfReader(data));
    const each = (layer: string, visit: (f: VectorTileFeature, extent: number) => void) => {
      const l = layers[layer];
      for (let i = 0; i < (l?.length ?? 0); i++) if (l) visit(l.feature(i), l.extent);
    };
    const toEarth =
      (extent: number) =>
      (x: number, y: number): LngLat => {
        const n = Math.PI * (1 - (2 * (at.y + y / extent)) / across);
        return [((at.x + x / extent) / across) * 360 - 180, (Math.atan(Math.sinh(n)) * 180) / Math.PI];
      };
    const lines = (f: VectorTileFeature, extent: number): LngLat[][] => {
      const earth = toEarth(extent);
      return f.loadGeometry().map((part) => part.map((p) => earth(p.x, p.y)));
    };
    /** Polygons cut exactly at the edge of the tile, so that halves from two tiles meet and do not overlap. */
    const areas = (f: VectorTileFeature, extent: number): PlaceArea[] => {
      const earth = toEarth(extent);
      const result: LngLat[][][] = [];
      for (const ring of f.loadGeometry()) {
        let doubled = 0;
        for (const [i, p] of ring.entries()) {
          const q = ring[(i + 1) % ring.length] ?? p;
          doubled += p.x * q.y - q.x * p.y;
        }
        const cut = clipRing(
          ring.slice(0, -1).map((p) => [p.x, p.y] as const),
          extent,
          0,
        ).map(([x, y]) => earth(x, y));
        // Outer rings turn one way, holes the other; a hole belongs to the ring before it.
        if (doubled > 0) result.push(cut.length > 2 ? [cut] : []);
        else if (cut.length > 2 && (result.at(-1)?.length ?? 0) > 0) result.at(-1)?.push(cut);
      }
      return result.filter((rings) => rings.length > 0);
    };

    each("building", (f, extent) => {
      if (f.type !== 3) return;
      const height = Number(f.properties.render_height);
      for (const area of areas(f, extent)) {
        // Five metres is what the map says when nobody has measured the house.
        found.buildings.push({ area, height: Number.isFinite(height) && height !== 5 ? height : undefined });
      }
    });
    each("water", (f, extent) => {
      if (f.type === 3 && text(f, "class") !== "swimming_pool" && text(f, "brunnel") !== "tunnel") {
        found.water.push(...areas(f, extent));
      }
    });
    each("landcover", (f, extent) => {
      const kind = text(f, "class");
      if (f.type === 3 && (kind === "wood" || (kind === "grass" && parkGrass.has(text(f, "subclass"))))) {
        found.parks.push(...areas(f, extent));
      }
    });
    each("landuse", (f, extent) => {
      if (f.type === 3 && sacred.has(text(f, "class"))) found.forbidden.push(...areas(f, extent));
    });
    each("transportation", (f, extent) => {
      const kind = text(f, "class");
      const pedestrian = text(f, "subclass") === "pedestrian";
      const crossing = text(f, "brunnel");
      if (crossing === "tunnel") return;
      if (f.type === 3) {
        if (pedestrian && crossing !== "bridge") found.squares.push(...areas(f, extent));
        return;
      }
      if (f.type !== 2 || ["rail", "transit", "ferry", "pier", "aerialway"].includes(kind)) return;
      const width = kind.endsWith("_construction") ? undefined : widths[pedestrian ? "pedestrian" : kind];
      for (const line of lines(f, extent)) {
        found.streets.push({ line, width, bridges: crossing === "bridge" ? [[0, 1]] : undefined });
      }
    });
    each("transportation_name", (f, extent) => {
      const name = nameOf(f);
      if (name && f.type === 2) for (const line of lines(f, extent)) found.names.streets.push({ name, line });
    });
    each("place", (f, extent) => {
      const rank = ["city", "town", "village", "hamlet", "suburb"].indexOf(text(f, "class"));
      const spot = lines(f, extent)[0]?.[0];
      if (rank >= 0 && nameOf(f) && spot) found.names.towns.push({ name: nameOf(f), at: spot, rank });
    });
  }
  return found;
}
