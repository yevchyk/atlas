import { type CellId, cellBoundary, cellEdgeMeters, cellOf, cellsWithinRadius, type LatLng } from "@atlas/shared";
import { useEffect, useState } from "react";
import { getPosition, type PlayerPosition, subscribePosition } from "../location/store";

const fallback: LatLng = { lat: 50.4501, lng: 30.5234 };
const SIZE = 520;

/** Local equirectangular projection around `origin`, meters → SVG pixels. */
function project(origin: LatLng, point: LatLng, metersPerPixel: number): [number, number] {
  const x = ((point.lng - origin.lng) * 111_320 * Math.cos((origin.lat * Math.PI) / 180)) / metersPerPixel;
  const y = ((point.lat - origin.lat) * 110_540) / metersPerPixel;
  return [SIZE / 2 + x, SIZE / 2 - y];
}

export function CellsModule() {
  const [position, setPosition] = useState<PlayerPosition | null>(getPosition());
  const [radius, setRadius] = useState(600);
  useEffect(() => subscribePosition(setPosition), []);

  const origin = position ?? fallback;
  const own = cellOf(origin);
  const cells: CellId[] = cellsWithinRadius(origin, radius);
  const metersPerPixel = (radius * 2.4) / SIZE;
  const [px, py] = project(origin, origin, metersPerPixel);

  return (
    <div>
      <p className="muted">
        Позиція береться із симулятора локації ({position ? "задана" : "не задана — показую Київ"}). Комірка H3 рівня 9,
        ребро ≈ {Math.round(cellEdgeMeters())} м.
      </p>
      <p>
        <label>
          Радіус{" "}
          <select value={radius} onChange={(event) => setRadius(Number(event.target.value))}>
            {[200, 600, 1000, 2000].map((r) => (
              <option key={r} value={r}>
                {r} м
              </option>
            ))}
          </select>
        </label>{" "}
        Комірок у радіусі: <strong>{cells.length}</strong>. Твоя комірка: <code>{own}</code>
      </p>
      <svg
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label="Комірки навколо гравця"
        style={{ background: "#fbf8f1", border: "1px solid #c9bc9c", borderRadius: 8 }}
      >
        {cells.map((cell) => (
          <polygon
            key={cell}
            points={cellBoundary(cell)
              .map((corner) => project(origin, corner, metersPerPixel).join(","))
              .join(" ")}
            fill={cell === own ? "#e0c97a" : "none"}
            stroke="#8a7a55"
            strokeWidth={1}
          />
        ))}
        <circle cx={px} cy={py} r={radius / metersPerPixel} fill="none" stroke="#a3271b" strokeDasharray="4 4" />
        <circle cx={px} cy={py} r={5} fill="#a3271b" />
      </svg>
    </div>
  );
}
