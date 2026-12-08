import { type CellMeasurement, cellBoundary, type LatLng, type TerrainConfig, type TerrainResult } from "@atlas/shared";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { useCallback, useEffect, useState } from "react";
import terrainJson from "../../../../content/world/terrain.json";
import { api } from "../api";
import { getPosition, type PlayerPosition, subscribePosition } from "../location/store";
import { GameMap } from "../map/GameMap";

const terrain = terrainJson as TerrainConfig;
const vaduz: LatLng = { lat: 47.1393, lng: 9.5228 };

/** Lab-only colours; the real look of terrain on the map is Codex's (assets/map/style.json). */
const colors: Record<string, string> = {
  forest: "#3f7d3a",
  water: "#3c7fb8",
  meadow: "#b5c76a",
  mountains: "#8a7462",
  residential: "#d9a066",
  industrial: "#7a6f86",
  center: "#c2452d",
};

interface CellTerrain extends TerrainResult {
  cell: string;
  measurement: CellMeasurement;
}

const kindName = (id: string) => terrain.kinds.find((k) => k.id === id)?.name ?? id;

type CellsGeoJson = Parameters<GeoJSONSource["setData"]>[0];

function toGeoJson(cells: CellTerrain[]): CellsGeoJson {
  return {
    type: "FeatureCollection",
    features: cells.map((cell) => {
      const ring = cellBoundary(cell.cell).map((p) => [p.lng, p.lat]);
      return {
        type: "Feature",
        properties: { terrain: cell.terrain, color: colors[cell.terrain] ?? "#999999" },
        geometry: { type: "Polygon", coordinates: [[...ring, ...ring.slice(0, 1)]] },
      };
    }),
  };
}

export function TerrainModule() {
  const [position, setPosition] = useState<PlayerPosition | null>(getPosition());
  const [cells, setCells] = useState<CellTerrain[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  useEffect(() => subscribePosition(setPosition), []);

  const center = position ?? vaduz;

  useEffect(() => {
    setError(null);
    api<{ cells: CellTerrain[] }>(`/world/terrain?lat=${center.lat}&lng=${center.lng}&radius=700`)
      .then((result) => setCells(result.cells))
      .catch((e: Error) => setError(`Сервер не відповів: ${e.message}. Запусти pnpm dev.`));
  }, [center.lat, center.lng]);

  const onReady = useCallback((instance: MapLibreMap) => {
    instance.addSource("terrain-cells", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    instance.addLayer({
      id: "terrain-cells-fill",
      type: "fill",
      source: "terrain-cells",
      paint: { "fill-color": ["get", "color"], "fill-opacity": 0.45 },
    });
    instance.addLayer({
      id: "terrain-cells-line",
      type: "line",
      source: "terrain-cells",
      paint: { "line-color": "#3d2f17", "line-width": 0.6, "line-opacity": 0.5 },
    });
    setMap(instance);
  }, []);

  useEffect(() => {
    (map?.getSource("terrain-cells") as GeoJSONSource | undefined)?.setData(toGeoJson(cells));
  }, [map, cells]);

  const counts = new Map<string, number>();
  for (const cell of cells) counts.set(cell.terrain, (counts.get(cell.terrain) ?? 0) + 1);
  const own = cells[0];

  return (
    <div>
      <p className="muted">
        Тип місцевості кожної комірки в радіусі 700 м від позиції із симулятора (без позиції — Вадуц). Потрібні дані
        OSM: <code>pnpm world:import apps/server/test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf</code> і пресет
        «Вадуц» у <a href="#/lab/location">симуляторі</a>. Без імпорту всі комірки — «Луки».
      </p>
      {error && <p className="error">{error}</p>}
      {own && (
        <p>
          Твоя комірка: <strong>{kindName(own.terrain)}</strong> (правило <code>{own.reason}</code>
          {own.dominant ? `, найбільше — ${own.dominant}` : ""}). Покриття:{" "}
          <code>{JSON.stringify(own.measurement.coverage)}</code>, вершин поруч: {own.measurement.mountainPoints}.
        </p>
      )}
      <ul className="legend">
        {terrain.kinds.map((kind) => (
          <li key={kind.id}>
            <span className="swatch" style={{ background: colors[kind.id] }} /> {kind.name}: {counts.get(kind.id) ?? 0}
          </li>
        ))}
      </ul>
      <GameMap center={center} player={position} zoom={14} onReady={onReady} />
    </div>
  );
}
