import type { FortView, NightPlan } from "@atlas/battle/field";
import { type ArmyView, CASTLE, type FieldScenario, squadsOnField } from "@atlas/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError } from "../../api";
import { PlaceCastle } from "../../castle/PlaceCastle";
import { refreshWallet, useWallet } from "../../economy/wallet";
import { Alarm } from "../../ui/Alarm";
import { hrefOf } from "../../ui/GameNav";
import { troubleText } from "../../ui/trouble";
import { FortEditor } from "../castle/FortEditor";
import type { Roster } from "../data";
import { SlotBoard } from "../slots/SlotBoard";
import { server } from "./api";

/** The player's own castle: the plan of its walls lives on the server, a drill runs right here. */
export function OnlineCastle({
  known,
  onDrill,
}: {
  known: Roster;
  onDrill: (fort: FortView, trial: FieldScenario) => void;
}) {
  const [fort, setFort] = useState<FortView | null>(null);
  const [army, setArmy] = useState<ArmyView | null>(null);
  const [none, setNone] = useState(false);
  const [night, setNight] = useState<NightPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const purse = useWallet();

  const load = useCallback(() => {
    setNone(false);
    setSaid(null);
    Promise.all([server.fort(), server.army()])
      .then(([castle, mine]) => {
        setFort(castle);
        setArmy(mine);
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.code === "no_castle") setNone(true);
        setSaid(troubleText(error));
      });
  }, []);
  useEffect(load, [load]);
  // The walls and those on them have changed: so has the balance of the night. Without an answer the page works.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another army at home means another night
  useEffect(() => {
    if (fort) server.nightPlan().then(setNight, () => setNight(null));
  }, [fort, army]);
  /** Squads with a name stay out of sieges, where people die for good. */
  const garrison = useMemo(() => {
    const here = army?.holders.find((h) => h.id === CASTLE)?.here ?? [];
    return squadsOnField(
      here.filter((s) => s.band === undefined),
      known.troops,
    );
  }, [army, known]);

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

  /** Squads move at once; the drawing waits for its own key. */
  const stand = async (request: Promise<ArmyView>) => {
    setBusy(true);
    setSaid(null);
    try {
      setArmy(await request);
    } catch (error) {
      setSaid(troubleText(error));
      await server.army().then(setArmy, () => undefined);
    }
    setBusy(false);
  };

  if (none) return <PlaceCastle onPlaced={load} />;
  if (!fort || !army) {
    return (
      <div className="fb-hall-body">
        {said ? <Alarm text={said} onRetry={load} /> : <p>Міряємо двір довкола замку…</p>}
      </div>
    );
  }
  return (
    <FortEditor
      fort={fort}
      night={night}
      known={known}
      garrison={garrison}
      board={
        <SlotBoard
          army={army}
          bands={army.bands}
          known={known}
          busy={busy}
          onPlaces={(places) => void stand(server.places(places))}
          onRelease={(squad) => void stand(server.release(squad))}
        />
      }
      busy={busy}
      said={said}
      money
      purse={purse}
      onSave={(plan) => change(() => server.saveFort(plan))}
      onRepair={() => change(server.repairFort)}
      onDrill={(_, trial) => onDrill(fort, trial)}
      onBack={() => {
        window.location.hash = hrefOf.castle;
      }}
    />
  );
}
