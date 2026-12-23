import type { FortPlan, FortView } from "@atlas/battle/field";
import type { Army } from "@atlas/shared";
import { useEffect, useState } from "react";
import { ApiError } from "../../api";
import { FortEditor } from "../castle/FortEditor";
import type { Roster } from "../data";
import { server } from "./api";

/** The player's own castle: the plan of its walls lives on the server, a drill runs right here. */
export function OnlineCastle({ known, onDrill }: { known: Roster; onDrill: (fort: FortView, plan: FortPlan) => void }) {
  const [fort, setFort] = useState<FortView | null>(null);
  const [home, setHome] = useState<Army>({});
  const [none, setNone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([server.fort(), server.army()])
      .then(([castle, army]) => {
        setFort(castle);
        // Those who are out at a battle may still be ordered to stay in the castle later.
        setHome(army.army);
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.code === "no_castle") setNone(true);
        setSaid((error as Error).message);
      });
  }, []);

  const change = async (request: () => Promise<FortView>) => {
    setBusy(true);
    setSaid(null);
    try {
      setFort(await request());
    } catch (error) {
      setSaid((error as Error).message);
    }
    setBusy(false);
  };

  if (!fort) {
    return (
      <div className="fb-hall-body">
        {said ? <p role="alert">{said}</p> : <p>Міряємо двір довкола замку…</p>}
        {none && (
          <p>
            <a href="#/castle">Поставити замок</a>
          </p>
        )}
      </div>
    );
  }
  return (
    <FortEditor
      fort={fort}
      known={known}
      home={home}
      busy={busy}
      said={said}
      money
      onSave={(plan) => change(() => server.saveFort(plan))}
      onRepair={() => change(server.repairFort)}
      onDrill={(plan) => onDrill(fort, plan)}
    />
  );
}
