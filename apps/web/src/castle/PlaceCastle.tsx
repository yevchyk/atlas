import type { ArmyView, PlayerNation } from "@atlas/shared";
import { useEffect, useState } from "react";
import { api } from "../api";
import { buildingOf } from "../battle3d/portraits";
import { nations } from "../battle3d/words";
import { tellWhere } from "../location/report";
import { getPosition, type PlayerPosition, subscribePosition } from "../location/store";
import { troubleText } from "../ui/trouble";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./household.css";

/** What stands under the flag of each nation. */
const firstHouse: Record<PlayerNation, string> = {
  volnytsia: "kurin",
  kniazivstvo: "hrydnytsia",
  zona: "stalker-den",
};

/** The first stone: a castle of the player's nation stands near the place where they are now. */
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
  const picture = nation === undefined ? null : buildingOf(firstHouse[nation ?? "volnytsia"]);
  return (
    <section className="hs-place">
      {picture && <img src={picture} alt="" />}
      <h2>Заклади замок</h2>
      <p>
        Він стане там, де ти зараз. Інші побачать не твою адресу, а точку за кілька сотень метрів. Перенести можна раз
        на 30 днів.
      </p>
      {nation && <p>Над брамою буде прапор твоєї фракції: {nations[nation]}.</p>}
      {said && <p role="alert">{said}</p>}
      {nation === null ? (
        <a className="fb-main" href="#/battles/army">
          Спершу обери фракцію
        </a>
      ) : (
        <button type="button" className="fb-main" disabled={busy || !here || !nation} onClick={place}>
          Закласти тут
        </button>
      )}
      {!here && nation !== null && (
        <p className="fb-hint">
          Гра ще не знає, де ти. Відкрий <a href="#/">мапу</a> і дозволь місцезнаходження.
        </p>
      )}
    </section>
  );
}
