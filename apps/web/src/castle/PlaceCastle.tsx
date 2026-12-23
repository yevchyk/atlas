import type { CastleView, LatLng } from "@atlas/shared";
import { useEffect, useState } from "react";
import factionsJson from "../../../../content/factions.json";
import { api } from "../api";
import { buildingOf } from "../battle3d/portraits";
import { getPosition } from "../location/store";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./household.css";

const factions = factionsJson as ReadonlyArray<{ id: string; name: string }>;
export const factionName = (id: string) => factions.find((f) => f.id === id)?.name ?? id;

/** The first stone: a castle stands near the place where the player is now. */
export function PlaceCastle({ onPlaced }: { onPlaced: () => void }) {
  const [choice, setChoice] = useState<string[]>([]);
  const [faction, setFaction] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    api<{ castle: CastleView | null; factions: string[] }>("/castle").then(
      (mine) => {
        setChoice(mine.factions);
        setFaction(mine.factions[0] ?? null);
      },
      (error: Error) => setSaid(error.message),
    );
  }, []);
  const here: LatLng | null = getPosition();
  const place = async () => {
    if (!here || !faction) return;
    setBusy(true);
    setSaid(null);
    try {
      await api("/castle", { method: "POST", body: { lat: here.lat, lng: here.lng, faction } });
      onPlaced();
    } catch (error) {
      setSaid((error as Error).message);
      setBusy(false);
    }
  };
  const picture = buildingOf("hrydnytsia");
  return (
    <section className="hs-place">
      {picture && <img src={picture} alt="" />}
      <h2>Заклади замок</h2>
      <p>
        Він стане там, де ти зараз. Інші побачать не твою адресу, а точку за кілька сотень метрів. Перенести можна раз
        на 30 днів.
      </p>
      <div className="fb-segment" role="radiogroup" aria-label="Чий це замок">
        {choice.map((id) => (
          // biome-ignore lint/a11y/useSemanticElements: a segmented switch, not a dot with a label
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={id === faction}
            className={id === faction ? "on" : ""}
            onClick={() => setFaction(id)}
          >
            {factionName(id)}
          </button>
        ))}
      </div>
      {said && <p role="alert">{said}</p>}
      <button type="button" className="fb-main" disabled={busy || !here || !faction} onClick={place}>
        Закласти тут
      </button>
      {!here && (
        <p className="fb-hint">
          Гра ще не знає, де ти. Відкрий <a href="#/">мапу</a> і дозволь місцезнаходження.
        </p>
      )}
    </section>
  );
}
