import type { ArmyView, TroopSources } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { refreshWallet, useWallet } from "../../economy/wallet";
import { Alarm } from "../../ui/Alarm";
import { troubleText } from "../../ui/trouble";
import { BarracksView } from "../Barracks";
import type { Roster } from "../data";
import { server } from "./api";
import { Leaders } from "./Leaders";
import { WildNearby } from "./WildNearby";

/** The army as the server knows it. What has gathered in the buildings is counted by the server, not here. */
export function OnlineArmy({ known, from }: { known: Roster; from: TroopSources }) {
  const [view, setView] = useState<ArmyView | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const purse = useWallet();

  const act = useCallback((work: Promise<ArmyView>) => {
    setBusy(true);
    setSaid(null);
    work
      .then(setView)
      .catch((error: unknown) => setSaid(troubleText(error)))
      .finally(() => setBusy(false));
  }, []);
  useEffect(() => {
    act(server.army());
    const t = setInterval(() => !document.hidden && act(server.army()), 60_000);
    return () => clearInterval(t);
  }, [act]);

  if (!view) {
    return (
      <div className="fb-hall-body">
        {said ? <Alarm text={said} onRetry={() => act(server.army())} /> : <p>Рахуємо військо…</p>}
      </div>
    );
  }
  return (
    <>
      {said && <Alarm text={said} />}
      <BarracksView
        known={known}
        from={from}
        nation={view.nation}
        canChange={view.canChange}
        army={view.army}
        away={view.away}
        dwellings={view.dwellings}
        bands={view.bands}
        fallen={view.fallen}
        met={view.bestiary}
        busy={busy}
        purse={purse}
        nearby={
          view.nation && (
            <>
              <Leaders leaders={view.leaders} onChange={setView} />
              <WildNearby onJoined={setView} />
            </>
          )
        }
        onBreakUp={(id) => act(server.breakUp(id))}
        onNation={(nation) => act(server.chooseNation(nation))}
        onRaise={(id, level) => act(server.raise(id, level).finally(refreshWallet))}
        onTake={(id) => act(server.take(id).then((r) => r.army))}
      />
    </>
  );
}
