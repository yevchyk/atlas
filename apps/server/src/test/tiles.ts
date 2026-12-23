import type { LngLat } from "@atlas/shared";
import { PbfWriter } from "pbf";
import { TILE_ZOOM, type TileAddress, type TileSource } from "../field/tiles";

/** A map feature drawn by hand: a line, or a polygon (outer ring first). */
export interface Drawn {
  layer: string;
  tags: Record<string, string | number>;
  line?: LngLat[];
  area?: LngLat[][];
  point?: LngLat;
}

const EXTENT = 4096;
const across = 2 ** TILE_ZOOM;

/** Writes features as a real vector tile. Everything is put into the tile whole, as map services do near the edges. */
export function drawTile({ x, y }: TileAddress, features: readonly Drawn[]): Uint8Array {
  const onTile = ([lng, lat]: LngLat): [number, number] => [
    Math.round((((lng + 180) / 360) * across - x) * EXTENT),
    Math.round((((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * across - y) * EXTENT),
  ];
  const zigzag = (n: number) => (n << 1) ^ (n >> 31);
  const tile = new PbfWriter();
  for (const layer of new Set(features.map((f) => f.layer))) {
    const keys: string[] = [];
    const values: Array<string | number> = [];
    const indexOf = <T>(list: T[], item: T) => (list.includes(item) ? list.indexOf(item) : list.push(item) - 1);
    tile.writeMessage(
      3,
      (_, pbf) => {
        pbf.writeVarintField(15, 2);
        pbf.writeStringField(1, layer);
        for (const f of features.filter((d) => d.layer === layer)) {
          const tags = Object.entries(f.tags).flatMap(([k, v]) => [indexOf(keys, k), indexOf(values, v)]);
          const shape: number[] = [];
          let [atX, atY] = [0, 0];
          const go = (points: Array<[number, number]>, close: boolean) => {
            points.forEach(([px, py], i) => {
              if (i === 0) shape.push((1 << 3) | 1);
              if (i === 1) shape.push(((points.length - 1) << 3) | 2);
              shape.push(zigzag(px - atX), zigzag(py - atY));
              [atX, atY] = [px, py];
            });
            if (close) shape.push((1 << 3) | 7);
          };
          if (f.point) go([onTile(f.point)], false);
          if (f.line) go(f.line.map(onTile), false);
          f.area?.forEach((ring, i) => {
            const points = ring.map(onTile);
            const twice = points.reduce((sum, [ax, ay], k) => {
              const [bx, by] = points[(k + 1) % points.length] as [number, number];
              return sum + ax * by - bx * ay;
            }, 0);
            // Outer rings go clockwise on the screen, holes the other way.
            go(twice > 0 === (i === 0) ? points : points.reverse(), true);
          });
          pbf.writeMessage(
            2,
            (_f, out) => {
              out.writePackedVarint(2, tags);
              out.writeVarintField(3, f.point ? 1 : f.line ? 2 : 3);
              out.writePackedVarint(4, shape);
            },
            null,
          );
        }
        for (const key of keys) pbf.writeStringField(3, key);
        for (const value of values) {
          pbf.writeMessage(
            4,
            (_v, out) => (typeof value === "string" ? out.writeStringField(1, value) : out.writeDoubleField(3, value)),
            null,
          );
        }
        pbf.writeVarintField(5, EXTENT);
      },
      null,
    );
  }
  return tile.finish();
}

/** A map service that knows only what is drawn. `asked` counts the tiles it has given. */
export function drawnTiles(features: readonly Drawn[]): TileSource & { asked: number } {
  const source = Object.assign(
    async (tile: TileAddress) => {
      source.asked += 1;
      return drawTile(tile, features);
    },
    { asked: 0 },
  );
  return source;
}

/** Metres east and north of a point as longitude and latitude. */
export const around =
  (lat: number, lng: number) =>
  (east: number, north: number): LngLat => [
    lng + east / (111_320 * Math.cos((lat * Math.PI) / 180)),
    lat + north / 110_574,
  ];

/** A small town: streets every 100 m, houses between them, a park, and a river with one bridge. */
export function drawTown(lat: number, lng: number): Drawn[] {
  const at = around(lat, lng);
  const box = (x: number, y: number, w: number, h: number): LngLat[][] => [
    [at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)],
  ];
  const town: Drawn[] = [
    { layer: "place", tags: { class: "town", name: "Testville", "name:uk": "Дослідне" }, point: at(300, 300) },
    { layer: "landcover", tags: { class: "wood" }, area: box(-90, -90, 80, 80) },
    { layer: "water", tags: { class: "river" }, area: box(130, -900, 30, 1800) },
  ];
  for (let i = -4; i <= 4; i++) {
    const main = i === 0;
    const tags = { class: main ? "primary" : "minor", name: main ? "Main" : `Street ${i}` };
    for (const line of [
      [at(i * 100, -500), at(i * 100, 500)],
      [at(-500, i * 100), at(500, i * 100)],
    ]) {
      const crosses = main && line[0]?.[1] === line[1]?.[1];
      town.push({ layer: "transportation", tags, line });
      if (crosses) {
        town.push({ layer: "transportation", tags: { ...tags, brunnel: "bridge" }, line: [at(125, 0), at(165, 0)] });
      }
      town.push({
        layer: "transportation_name",
        tags: { name: tags.name, "name:uk": main ? "Головна вулиця" : `Вулиця ${i}` },
        line,
      });
    }
    for (let j = -4; j <= 4; j++) {
      if (i === -1 && j === -1) continue;
      town.push({ layer: "building", tags: { render_height: 12 }, area: box(i * 100 + 25, j * 100 + 25, 20, 30) });
    }
  }
  return town;
}
