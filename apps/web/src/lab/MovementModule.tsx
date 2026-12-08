import { cellOf, checkMovement, type LatLng, type MovementConfig } from "@atlas/shared";
import { useState } from "react";
import movementJson from "../../../../content/world/movement.json";
import { ApiError, api } from "../api";
import { useSession } from "../auth/session";

const config = movementJson as MovementConfig;

const places: Array<{ name: string; point: LatLng }> = [
  { name: "Київ, Майдан", point: { lat: 50.4501, lng: 30.5234 } },
  { name: "Житомир (≈130 км)", point: { lat: 50.2547, lng: 28.6587 } },
  { name: "Львів (≈470 км)", point: { lat: 49.8397, lng: 24.0297 } },
  { name: "Київ, 300 м від Майдану", point: { lat: 50.4528, lng: 30.5234 } },
];

export function MovementModule() {
  const session = useSession();
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(1);
  const [minutes, setMinutes] = useState(60);
  const [serverResult, setServerResult] = useState<string | null>(null);

  const kyiv: LatLng = { lat: 50.4501, lng: 30.5234 };
  const a = places[from]?.point ?? kyiv;
  const b = places[to]?.point ?? kyiv;
  const check = checkMovement({ cell: cellOf(a), at: 0 }, { point: b, at: minutes * 60_000 }, config);

  const tryOnServer = async () => {
    setServerResult(null);
    try {
      if (session.state.status !== "player") {
        await api("/auth/dev-login", { method: "POST" });
        await session.refresh();
      }
      await api("/location", { method: "POST", body: { ...a, source: "gps" } });
      await api("/location", { method: "POST", body: { ...b, source: "gps" } });
      setServerResult("Сервер прийняв обидві точки.");
    } catch (error) {
      setServerResult(error instanceof ApiError ? `Сервер відмовив: ${error.message}` : String(error));
    }
  };

  const select = (value: number, onChange: (v: number) => void) => (
    <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {places.map((p, i) => (
        <option key={p.name} value={i}>
          {p.name}
        </option>
      ))}
    </select>
  );

  return (
    <div>
      <p className="muted">
        Базовий античит: сервер не приймає GPS-точку, якщо з попередньої туди не дістатися навіть літаком (понад{" "}
        {config.maxSpeedMps} м/с ≈ {Math.round(config.maxSpeedMps * 3.6)} км/год, із запасом {config.slackMeters} м на
        розмір комірки й похибку). Обмеження швидкості для гри немає: поїзд і авто — нормально. Симулятор у розробці не
        перевіряється.
      </p>
      <p>
        Звідки {select(from, setFrom)} куди {select(to, setTo)} за{" "}
        <input
          type="number"
          min={0}
          value={minutes}
          onChange={(e) => setMinutes(Math.max(0, Number(e.target.value) || 0))}
          style={{ width: 80 }}
        />{" "}
        хв
      </p>
      <p>
        Відстань {(check.distanceMeters / 1000).toFixed(1)} км, потрібна швидкість {Math.round(check.speedMps * 3.6)}{" "}
        км/год — <strong className={check.ok ? undefined : "error"}>{check.ok ? "можливо" : "відхилити"}</strong>.
      </p>
      <p>
        <button type="button" onClick={tryOnServer}>
          Надіслати обидві точки на сервер одразу одна за одною
        </button>{" "}
        <span className="muted">(як тестовий гравець, джерело GPS)</span>
      </p>
      {serverResult && <p className="notice">{serverResult}</p>}
    </div>
  );
}
