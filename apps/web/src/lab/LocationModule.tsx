import { type LatLng, offsetMeters, travelSpeeds } from "@atlas/shared";
import { useEffect, useState } from "react";
import {
  getPosition,
  type PlayerPosition,
  simulateAt,
  simulateRoute,
  stopRoute,
  subscribePosition,
} from "../location/store";

const presets: Array<{ name: string; point: LatLng }> = [
  { name: "Київ, Майдан", point: { lat: 50.4501, lng: 30.5234 } },
  { name: "Галич, замок", point: { lat: 49.1247, lng: 24.7299 } },
  { name: "Житомир, центр", point: { lat: 50.2547, lng: 28.6587 } },
  { name: "Вадуц (тестові дані OSM)", point: { lat: 47.1393, lng: 9.5228 } },
];

type Speed = keyof typeof travelSpeeds;
const speedNames: Record<Speed, string> = { walk: "пішки", run: "біг", bike: "велосипед", car: "авто" };

/** A square loop of `side` meters starting at `origin`: east, north, west, back south. */
function loop(origin: LatLng, side: number): LatLng[] {
  const b = offsetMeters(origin, side, 90);
  const c = offsetMeters(b, side, 0);
  const d = offsetMeters(c, side, 270);
  return [origin, b, c, d, origin];
}

export function LocationModule() {
  const [position, setPositionState] = useState<PlayerPosition | null>(getPosition());
  const [lat, setLat] = useState("50.4501");
  const [lng, setLng] = useState("30.5234");
  const [speed, setSpeed] = useState<Speed>("walk");
  const [timeScale, setTimeScale] = useState(10);
  const [progress, setProgress] = useState("");
  const [server, setServer] = useState("");

  useEffect(() => subscribePosition(setPositionState), []);
  useEffect(() => () => stopRoute(), []);

  useEffect(() => {
    if (!position) return;
    fetch("/api/location", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lat: position.lat, lng: position.lng, source: position.source }),
    })
      .then(async (response) => setServer(`${response.status}: ${await response.text()}`))
      .catch(() => setServer("сервер недоступний (запусти pnpm dev)"));
  }, [position]);

  const place = (point: LatLng) => {
    setLat(point.lat.toFixed(6));
    setLng(point.lng.toFixed(6));
    simulateAt(point);
  };

  const walkLoop = () => {
    const origin = position ?? { lat: Number(lat), lng: Number(lng) };
    simulateRoute(loop(origin, 300), travelSpeeds[speed], timeScale, {
      onProgress: (traveled, total, done) =>
        setProgress(`${Math.round(traveled)} з ${Math.round(total)} м${done ? " — маршрут завершено" : ""}`),
    });
  };

  return (
    <div>
      <p>
        {presets.map((preset) => (
          <button key={preset.name} type="button" onClick={() => place(preset.point)} style={{ marginRight: 8 }}>
            {preset.name}
          </button>
        ))}
      </p>
      <p>
        <label>
          Широта <input value={lat} onChange={(event) => setLat(event.target.value)} size={10} />
        </label>{" "}
        <label>
          Довгота <input value={lng} onChange={(event) => setLng(event.target.value)} size={10} />
        </label>{" "}
        <button type="button" onClick={() => place({ lat: Number(lat), lng: Number(lng) })}>
          Поставити тут
        </button>
      </p>
      <p>
        <label>
          Швидкість{" "}
          <select value={speed} onChange={(event) => setSpeed(event.target.value as Speed)}>
            {(Object.keys(travelSpeeds) as Speed[]).map((key) => (
              <option key={key} value={key}>
                {speedNames[key]} ({travelSpeeds[key]} м/с)
              </option>
            ))}
          </select>
        </label>{" "}
        <label>
          Прискорення часу{" "}
          <select value={timeScale} onChange={(event) => setTimeScale(Number(event.target.value))}>
            {[1, 10, 60].map((scale) => (
              <option key={scale} value={scale}>
                ×{scale}
              </option>
            ))}
          </select>
        </label>{" "}
        <button type="button" onClick={walkLoop}>
          Пройти коло 300 × 300 м
        </button>{" "}
        <button type="button" onClick={stopRoute}>
          Зупинити
        </button>
      </p>
      <p>
        Позиція:{" "}
        {position ? `${position.lat.toFixed(6)}, ${position.lng.toFixed(6)} (${position.source})` : "ще не задана"}
      </p>
      {progress && <p>Маршрут: {progress}</p>}
      {server && <p className="muted">Відповідь сервера: {server}</p>}
    </div>
  );
}
