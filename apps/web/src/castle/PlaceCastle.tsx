import type { ArmyView, PlayerNation } from "@atlas/shared";
import { useEffect, useState } from "react";
import { api } from "../api";
import { tellWhere } from "../location/report";
import { getPosition, type PlayerPosition, subscribePosition } from "../location/store";
import { troubleText } from "../ui/trouble";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./household.css";

/** The first stone: an empty yard with a gate, and a castle near the place where the player is now. */
export function PlaceCastle({ onPlaced }: { onPlaced: () => void }) {
  const [nation, setNation] = useState<PlayerNation | null | undefined>(undefined);
  const [here, setHere] = useState<PlayerPosition | null>(getPosition());
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    api<ArmyView>("/army").then(
      (army) => setNation(army.nation),
      (error: unknown) => setSaid(troubleText(error)),
    );
  }, []);
  useEffect(() => subscribePosition(setHere), []);
  const place = async () => {
    if (!here) return;
    setBusy(true);
    setSaid(null);
    try {
      // The server believes only a fresh word about where the player is.
      await tellWhere();
      await api("/castle", { method: "POST", body: { lat: here.lat, lng: here.lng } });
      onPlaced();
    } catch (error) {
      setSaid(troubleText(error));
      setBusy(false);
    }
  };
  return (
    <section className="hs-place">
      <div className="ui-panel">
        <h2>Заклади замок</h2>
        <p>
          Тут житимуть твої бійці й збиратиметься золото. Інші побачать не твою адресу, а точку за кілька сотень метрів.
        </p>
        <small>Перенести можна раз на 30 днів.</small>
        {said && <p role="alert">{said}</p>}
        {!here && nation !== null && (
          <p>
            Гра ще не знає, де ти. Відкрий <a href="#/">мапу</a> і дозволь місцезнаходження.
          </p>
        )}
        {nation === null ? (
          <a className="fb-main" href="#/battles/army">
            Спершу обери фракцію
          </a>
        ) : (
          <button type="button" className="fb-main" disabled={busy || !here || !nation} onClick={place}>
            Закласти тут
          </button>
        )}
      </div>
    </section>
  );
}
