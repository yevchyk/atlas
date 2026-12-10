import { cellBoundary, type LatLng, type WorldObjectsConfig } from "@atlas/shared";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import objectsJson from "../../../../content/world/objects.json";
import terrainJson from "../../../../content/world/terrain.json";
import { api } from "../api";
import { getPosition, type PlayerPosition, subscribePosition } from "../location/store";
import { GameMap } from "../map/GameMap";

const catalogue = objectsJson as WorldObjectsConfig;
const terrainNames = new Map(terrainJson.kinds.map((k) => [k.id, k.name]));
const schaan: LatLng = { lat: 47.1705, lng: 9.514 };

/** Lab-only marker colours; real object art comes from Codex. */
const colors: Record<string, string> = {
  sawmill: "#3f7d3a",
  "ore-mine": "#6b5a4a",
  fair: "#d4a017",
  "water-mill": "#3c7fb8",
  windmill: "#b5c76a",
  "alchemy-lab": "#7a4e9c",
  "sulfur-spring": "#c9b22e",
  "crystal-cave": "#4fb3c9",
  "gem-shoal": "#e07a9a",
  chest: "#8a5a2b",
  lair: "#a3261c",
};

interface WorldObject {
  id: string;
  cell: string;
  kind: string;
  level: number;
  lat: number;
  lng: number;
  distance: number;
}

interface Response {
  period: number;
  currentPeriod: number;
  periodEndsAt: string;
  cells: Array<{ cell: string; terrain: string; allowedShare: number; count: number }>;
  objects: WorldObject[];
}

type Data = Parameters<GeoJSONSource["setData"]>[0];
const kindName = (id: string) => catalogue.objects.find((o) => o.id === id)?.name ?? id;

export function WorldObjectsModule() {
  const [position, setPosition] = useState<PlayerPosition | null>(getPosition());
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<Response | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [reload, setReload] = useState(0);
  const [sameAsBefore, setSameAsBefore] = useState<boolean | null>(null);
  const previous = useRef<Response | null>(null);
  useEffect(() => subscribePosition(setPosition), []);

  const center = position ?? schaan;
  const period = data ? data.currentPeriod + offset : undefined;

  // biome-ignore lint/correctness/useExhaustiveDependencies: reload is a manual refresh trigger
  useEffect(() => {
    setError(null);
    const query = `lat=${center.lat}&lng=${center.lng}&radius=600${period !== undefined ? `&period=${period}` : ""}`;
    api<Response>(`/dev/world/objects?${query}`)
      .then((next) => {
        const before = previous.current;
        setSameAsBefore(
          before && before.period === next.period
            ? JSON.stringify(before.objects) === JSON.stringify(next.objects)
            : null,
        );
        previous.current = next;
        setData(next);
      })
      .catch((e: Error) => setError(`Сервер не відповів: ${e.message}. Запусти pnpm dev.`));
  }, [center.lat, center.lng, offset, reload]);

  const onReady = useCallback((instance: MapLibreMap) => {
    const empty = { type: "FeatureCollection" as const, features: [] };
    instance.addSource("wo-cells", { type: "geojson", data: empty });
    instance.addSource("wo-objects", { type: "geojson", data: empty });
    instance.addLayer({
      id: "wo-cells",
      type: "line",
      source: "wo-cells",
      paint: { "line-color": "#3d2f17", "line-width": 0.5, "line-opacity": 0.4 },
    });
    instance.addLayer({
      id: "wo-objects",
      type: "circle",
      source: "wo-objects",
      paint: {
        "circle-radius": ["+", 4, ["*", 2, ["get", "level"]]],
        "circle-color": ["get", "color"],
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 1.5,
      },
    });
    instance.addLayer({
      id: "wo-labels",
      type: "symbol",
      source: "wo-objects",
      minzoom: 15,
      layout: {
        "text-field": ["get", "label"],
        "text-font": ["Noto Sans Regular"],
        "text-size": 11,
        "text-offset": [0, 1.3],
        "text-anchor": "top",
      },
      paint: { "text-color": "#3d2f17", "text-halo-color": "#fbf6e8", "text-halo-width": 1.5 },
    });
    setMap(instance);
  }, []);

  useEffect(() => {
    if (!map || !data) return;
    const cells: Data = {
      type: "FeatureCollection",
      features: data.cells.map((c) => {
        const ring = cellBoundary(c.cell).map((p) => [p.lng, p.lat]);
        return {
          type: "Feature",
          properties: {},
          geometry: { type: "Polygon", coordinates: [[...ring, ...ring.slice(0, 1)]] },
        };
      }),
    };
    const objects: Data = {
      type: "FeatureCollection",
      features: data.objects.map((o) => ({
        type: "Feature",
        properties: { color: colors[o.kind] ?? "#555555", level: o.level, label: `${kindName(o.kind)} ${o.level}` },
        geometry: { type: "Point", coordinates: [o.lng, o.lat] },
      })),
    };
    (map.getSource("wo-cells") as GeoJSONSource | undefined)?.setData(cells);
    (map.getSource("wo-objects") as GeoJSONSource | undefined)?.setData(objects);
  }, [map, data]);

  const counts = new Map<string, number>();
  for (const o of data?.objects ?? []) counts.set(o.kind, (counts.get(o.kind) ?? 0) + 1);
  const empty = data?.cells.filter((c) => c.count === 0).length ?? 0;

  return (
    <div>
      <p className="muted">
        Об'єкти, які гра сама ставить у комірках у радіусі 600 м: за місцевістю, поза забороненими зонами, однакові
        протягом періоду ({catalogue.periodHours} год). Без позиції — Шаан. Каталог —{" "}
        <code>content/world/objects.json</code>.
      </p>
      {error && <p className="error">{error}</p>}
      <p>
        Період:{" "}
        {[0, 1, 2].map((o) => (
          <button key={o} type="button" onClick={() => setOffset(o)} disabled={o === offset}>
            {o === 0 ? "поточний" : `+${o}`}
          </button>
        ))}{" "}
        <button type="button" onClick={() => setReload((r) => r + 1)}>
          Запитати ще раз
        </button>{" "}
        {sameAsBefore === true && <strong>Той самий набір — генерація детермінована.</strong>}
        {sameAsBefore === false && <strong className="error">Набір змінився!</strong>}
      </p>
      {data && (
        <p>
          Період {data.period}, діє до {new Date(data.periodEndsAt).toLocaleString("uk-UA")}. Комірок:{" "}
          {data.cells.length}, без об'єктів (майже все заборонено): {empty}. Об'єктів: {data.objects.length}.
        </p>
      )}
      <ul className="legend">
        {catalogue.objects.map((o) => (
          <li key={o.id}>
            <span className="swatch" style={{ background: colors[o.id] }} /> {o.name}: {counts.get(o.id) ?? 0}
          </li>
        ))}
      </ul>
      <GameMap center={center} player={position} zoom={15} onReady={onReady} />
      {data && data.objects.length > 0 && (
        <details>
          <summary>Найближчі об'єкти</summary>
          <ol>
            {data.objects.slice(0, 12).map((o) => (
              <li key={o.id}>
                {kindName(o.kind)}, рівень {o.level} — {o.distance} м (
                {terrainNames.get(data.cells.find((c) => c.cell === o.cell)?.terrain ?? "") ?? "?"})
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
