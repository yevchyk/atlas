import type { FortPlan, FortView, NightPlan } from "@atlas/battle/field";
import type { Army } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../../api";
import { CastleTabs } from "../../castle/CastleTabs";
import { PlaceCastle } from "../../castle/PlaceCastle";
import { refreshWallet, useWallet } from "../../economy/wallet";
import { Alarm } from "../../ui/Alarm";
import { troubleText } from "../../ui/trouble";
import { FortEditor } from "../castle/FortEditor";
import type { Roster } from "../data";
import { server } from "./api";
import { TonightSign } from "./Night";

/** The player's own castle: the plan of its walls lives on the server, a drill runs right here. */
export function OnlineCastle({
  known,
  onDrill,
}: {
  known: Roster;
  onDrill: (fort: FortView, plan: FortPlan, night: NightPlan | null) => void;
}) {
  const [fort, setFort] = useState<FortView | null>(null);
  const [home, setHome] = useState<Army>({});
  const [none, setNone] = useState(false);
  const [night, setNight] = useState<NightPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const purse = useWallet();

  const load = useCallback(() => {
    setNone(false);
    setSaid(null);
    Promise.all([server.fort(), server.army()])
      .then(([castle, army]) => {
        setFort(castle);
        // Those who are out at a battle may still be ordered to stay in the castle later.
        setHome(army.army);
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.code === "no_castle") setNone(true);
        setSaid(troubleText(error));
      });
  }, []);
  useEffect(load, [load]);
  // The walls and those on them have changed: so has the balance of the night. Without an answer the page works.
  useEffect(() => {
    if (fort) server.nightPlan().then(setNight, () => setNight(null));
  }, [fort]);

  const change = async (request: () => Promise<FortView>) => {
    setBusy(true);
    setSaid(null);
    try {
      setFort(await request());
      await refreshWallet();
    } catch (error) {
      setSaid(troubleText(error));
    }
    setBusy(false);
  };

  if (!fort) {
    return (
      <div className="fb-hall-body">
        {!none && <CastleTabs at="fort" />}
        {none ? (
          <PlaceCastle onPlaced={load} />
        ) : said ? (
          <Alarm text={said} onRetry={load} />
        ) : (
          <p>Міряємо двір довкола замку…</p>
        )}
      </div>
    );
  }
  return (
    <FortEditor
      fort={fort}
      top={
        <>
          <CastleTabs at="fort" />
          {night && <TonightSign plan={night} />}
        </>
      }
      drill={night ? "Проба ночі" : undefined}
      known={known}
      home={home}
      busy={busy}
      said={said}
      money
      purse={purse}
      onSave={(plan) => change(() => server.saveFort(plan))}
      onRepair={() => change(server.repairFort)}
      onDrill={(plan) => onDrill(fort, plan, night)}
    />
  );
}
