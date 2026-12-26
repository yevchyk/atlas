import type { ArmyView, TroopSources } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../../api";
import { refreshWallet, useWallet } from "../../economy/wallet";
import { OnlineWonders } from "../../estate/OnlineWonders";
import { Alarm } from "../../ui/Alarm";
import { hrefOf } from "../../ui/GameNav";
import { troubleText } from "../../ui/trouble";
import { BarracksView } from "../Barracks";
import type { Roster } from "../data";
import { server } from "./api";
import { Leaders } from "./Leaders";
import { wish } from "./wish";

/** House after house: one that has nobody for the free places does not keep the others from filling them. */
async function takeAll(ids: readonly string[]): Promise<ArmyView> {
  let army: ArmyView | null = null;
  for (const id of ids) {
    try {
      army = (await server.take(id)).army;
    } catch (error) {
      if (!(error instanceof ApiError && error.code === "no_room")) throw error;
    }
  }
  return army ?? server.army();
}
const waitIn = ({ dwellings }: ArmyView, ids: readonly string[]): boolean =>
  dwellings.some((d) => ids.includes(d.id) && d.stock.some((s) => s.ready > 0));

/** The army as the server knows it. What has gathered in the buildings is counted by the server, not here. */
export function OnlineArmy({ known, from, tab }: { known: Roster; from: TroopSources; tab?: string | undefined }) {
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
  /** Somebody stands otherwise than the page thought: the page looks again and says why. */
  const anew = (error: unknown): Promise<ArmyView> => {
    setSaid(troubleText(error));
    return server.army();
  };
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
        standings={view}
        dwellings={view.dwellings}
        estate={view.estate}
        bands={view.bands}
        fallen={view.fallen}
        met={view.bestiary}
        tab={tab}
        busy={busy}
        purse={purse}
        heroes={<Leaders leaders={view.leaders} onChange={setView} />}
        wonders={<OnlineWonders known={known} from={from} onArmy={setView} />}
        onPlace={(id, stands, instead) => act(server.place(id, stands, instead))}
        onBlueprint={(troop) => act(server.blueprint(troop).then(({ army }) => army))}
        onPlaces={(places) => act(server.places(places).catch(anew))}
        onRelease={(squad) => act(server.release(squad).catch(anew))}
        onBreakUp={(id) => act(server.breakUp(id))}
        onNation={(nation) => {
          const first = view.nation === null;
          act(
            server.chooseNation(nation).then((army) => {
              // The captain has given something for the first house: the next thing is a place for it. Whoever was
              // on the way to a battle goes on.
              if (first) window.location.hash = wish.back ?? hrefOf.castle;
              wish.back = null;
              return army;
            }),
          );
        }}
        onRaise={(id, level) => act(server.raise(id, level).finally(refreshWallet))}
        onTake={(ids) =>
          act(
            takeAll(ids).then((army) => {
              if (waitIn(army, ids)) setSaid("Усі місця зайняті. Хто не вмістився, чекає в будівлі.");
              return army;
            }),
          )
        }
        onBattles={() => {
          window.location.hash = hrefOf.battles;
        }}
      />
    </>
  );
}
