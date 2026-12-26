import type { ArmyView, TroopSources, WondersView } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import type { Roster } from "../battle3d/data";
import { server } from "../battle3d/online/api";
import { Facade } from "../castle/Facade";
import { getPosition, type PlayerPosition, subscribePosition } from "../location/store";
import { Alarm } from "../ui/Alarm";
import { tell } from "../ui/news";
import { troubleText } from "../ui/trouble";
import { Wonders } from "./Wonders";

/** Places of power as the server knows them. */
export function OnlineWonders({
  known,
  from,
  onArmy,
}: {
  known: Roster;
  from: TroopSources;
  /** The army and its houses after a present. */
  onArmy: (army: ArmyView) => void;
}) {
  const [view, setView] = useState<WondersView | null>(null);
  const [here, setHere] = useState<PlayerPosition | null>(getPosition());
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const load = useCallback(() => {
    setSaid(null);
    server.wonders().then(setView, (error: unknown) => setSaid(troubleText(error)));
  }, []);
  useEffect(load, [load]);
  useEffect(() => subscribePosition(setHere), []);

  const visit = (id: string) => {
    setBusy(true);
    setSaid(null);
    server
      .visitWonder(id)
      .then(({ dwelling, stands, army }) => {
        const house = from.dwellings.find((d) => d.id === dwelling);
        tell({
          sign: <Facade house={dwelling} face={house?.fighters[0]?.troop ?? null} known={known} />,
          say: house?.name ?? dwelling,
          about: stands ? "Уже стоїть у твоєму замку" : "Чекає в архіві: усі місця зайняті",
        });
        onArmy(army);
        load();
      })
      .catch((error: unknown) => setSaid(troubleText(error)))
      .finally(() => setBusy(false));
  };

  if (!view) return said ? <Alarm text={said} onRetry={load} /> : <p role="status">Гортаємо мапу…</p>;
  return (
    <>
      {said && <Alarm text={said} />}
      <Wonders view={view} here={here} from={from} known={known} busy={busy} onVisit={visit} />
    </>
  );
}
