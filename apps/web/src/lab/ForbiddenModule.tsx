import { cellBoundary, type ForbiddenConfig, type LatLng } from "@atlas/shared";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { useCallback, useEffect, useState } from "react";
import forbiddenJson from "../../../../content/world/forbidden.json";
import { api } from "../api";
import { getPosition, type PlayerPosition, subscribePosition } from "../location/store";
import { GameMap } from "../map/GameMap";

const forbidden = forbiddenJson as ForbiddenConfig;
const schaan: LatLng = { lat: 47.1705, lng: 9.514 };

interface CellResult {
  cell: string;
  allowedShare: number;
  points: LatLng[];
  shapes: Array<{ zone: string; geometry: unknown }>;
}

type Data = Parameters<GeoJSONSource["setData"]>[0];

function toLayers(cells: CellResult[]): { cells: Data; shapes: Data; points: Data } {
  return {
    cells: {
      type: "FeatureCollection",
      features: cells.map((c) => {
        const ring = cellBoundary(c.cell).map((p) => [p.lng, p.lat]);
        return {
          type: "Feature",
          properties: {},
          geometry: { type: "Polygon", coordinates: [[...ring, ...ring.slice(0, 1)]] },
        };
      }),
    },
    shapes: {
      type: "FeatureCollection",
      features: cells.flatMap((c) =>
        c.shapes.map((s) => ({
          type: "Feature" as const,
          properties: { zone: s.zone },
          geometry: s.geometry as never,
        })),
      ),
    },
    points: {
      type: "FeatureCollection",
      features: cells.flatMap((c) =>
        c.points.map((p) => ({
          type: "Feature" as const,
          properties: {},
          geometry: { type: "Point" as const, coordinates: [p.lng, p.lat] },
        })),
      ),
    },
  };
}

export function ForbiddenModule() {
  const [position, setPosition] = useState<PlayerPosition | null>(getPosition());
  const [cells, setCells] = useState<CellResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  useEffect(() => subscribePosition(setPosition), []);

  const center = position ?? schaan;

  useEffect(() => {
    setError(null);
    api<{ cells: CellResult[] }>(`/dev/world/forbidden?lat=${center.lat}&lng=${center.lng}&radius=500`)
      .then((result) => setCells(result.cells))
      .catch((e: Error) => setError(`Сервер не відповів: ${e.message}. Запусти pnpm dev.`));
  }, [center.lat, center.lng]);

  const onReady = useCallback((instance: MapLibreMap) => {
    const empty = { type: "FeatureCollection" as const, features: [] };
    instance.addSource("fz-cells", { type: "geojson", data: empty });
    instance.addSource("fz-shapes", { type: "geojson", data: empty });
    instance.addSource("fz-points", { type: "geojson", data: empty });
    instance.addLayer({
      id: "fz-cells",
      type: "line",
      source: "fz-cells",
      paint: { "line-color": "#3d2f17", "line-width": 0.6, "line-opacity": 0.5 },
    });
    instance.addLayer({
      id: "fz-shapes",
      type: "fill",
      source: "fz-shapes",
      paint: { "fill-color": "#c2271b", "fill-opacity": 0.35 },
    });
    instance.addLayer({
      id: "fz-points",
      type: "circle",
      source: "fz-points",
      paint: {
        "circle-radius": 4,
        "circle-color": "#1f6f3a",
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 1,
      },
    });
    setMap(instance);
  }, []);

  useEffect(() => {
    if (!map) return;
    const layers = toLayers(cells);
    (map.getSource("fz-cells") as GeoJSONSource | undefined)?.setData(layers.cells);
    (map.getSource("fz-shapes") as GeoJSONSource | undefined)?.setData(layers.shapes);
    (map.getSource("fz-points") as GeoJSONSource | undefined)?.setData(layers.points);
  }, [map, cells]);

  const zonesSeen = new Set(cells.flatMap((c) => c.shapes.map((s) => s.zone)));
  const blocked = cells.filter((c) => c.allowedShare < 0.001).length;

  return (
    <div>
      <p className="muted">
        Червоне — заборонені зони (з запасом), зелені точки — куди генератор може поставити об'єкт (по 3 на комірку).
        Без позиції — Шаан (Ліхтенштейн): там залізниця, цвинтар і річка. Потрібен імпорт OSM, як у модулі «Місцевість».
      </p>
      {error && <p className="error">{error}</p>}
      <p>
        Комірок: {cells.length}, повністю заборонених: {blocked}. Зони поруч:{" "}
        {zonesSeen.size === 0
          ? "немає"
          : [...zonesSeen].map((id) => forbidden.zones.find((z) => z.id === id)?.name ?? id).join(", ")}
        .
      </p>
      <details>
        <summary>Список заборонених зон ({forbidden.zones.length})</summary>
        <ul>
          {forbidden.zones.map((zone) => (
            <li key={zone.id}>
              {zone.name} — запас {zone.bufferMeters} м
            </li>
          ))}
        </ul>
      </details>
      <GameMap center={center} player={position} zoom={15} onReady={onReady} />
    </div>
  );
}
