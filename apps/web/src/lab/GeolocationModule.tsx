import { useEffect, useState } from "react";
import { getGpsStatus, restartGps, subscribeGpsStatus } from "../location/gps";
import type { GpsStatus } from "../location/gps-status";
import { LocationNotice } from "../location/LocationNotice";
import {
  getMode,
  getPosition,
  type PlayerPosition,
  type PositionMode,
  subscribeMode,
  subscribePosition,
  switchToGps,
} from "../location/store";

const previews: Array<{ title: string; status: GpsStatus }> = [
  { title: "Чекаємо на GPS", status: { kind: "waiting" } },
  { title: "Доступ заборонено", status: { kind: "denied" } },
  { title: "Не https", status: { kind: "insecure" } },
  { title: "Браузер не вміє", status: { kind: "unsupported" } },
  { title: "Довго немає сигналу", status: { kind: "timeout" } },
];

export function GeolocationModule() {
  const [status, setStatus] = useState<GpsStatus>(getGpsStatus());
  const [position, setPosition] = useState<PlayerPosition | null>(getPosition());
  const [mode, setMode] = useState<PositionMode>(getMode());

  useEffect(() => subscribeGpsStatus(setStatus), []);
  useEffect(() => subscribePosition(setPosition), []);
  useEffect(() => subscribeMode(setMode), []);

  const enableGps = () => {
    switchToGps();
    restartGps();
  };

  return (
    <div>
      <p>
        Режим: <strong>{mode === "gps" ? "справжній GPS" : "симулятор"}</strong>. Стан GPS: <code>{status.kind}</code>
        {status.kind === "active" && <> (точність ±{Math.round(status.accuracy)} м)</>}.
      </p>
      <p>
        Позиція:{" "}
        {position ? (
          <code>
            {position.lat.toFixed(5)}, {position.lng.toFixed(5)} ({position.source})
          </code>
        ) : (
          "невідома"
        )}
      </p>
      <button type="button" onClick={enableGps}>
        Увімкнути справжній GPS
      </button>
      <p className="muted">
        Браузер спитає дозвіл. Поки працює симулятор, сигнали GPS ігноруються; ця кнопка повертає керування GPS.
      </p>

      <h2>Що бачить гравець</h2>
      {previews.map((preview) => (
        <div key={preview.title} className="lab-preview">
          <h3>{preview.title}</h3>
          <LocationNotice status={preview.status} onRetry={() => undefined} />
        </div>
      ))}
    </div>
  );
}
