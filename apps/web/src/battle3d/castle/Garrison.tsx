import { type FortPlan, type FortView, strategyIds } from "@atlas/battle/field";
import type { Army } from "@atlas/shared";
import { Sheet } from "../../ui/Sheet";
import { type Roster, fortRules as rules } from "../data";
import { SquadPicker } from "../SquadPicker";
import { doctrines } from "../words";

/** Who stands on the walls while the owner sleeps, and how they fight. */
export function Garrison(p: {
  fort: FortView;
  known: Roster;
  home: Army;
  garrison: FortPlan["garrison"];
  doctrine: FortPlan["doctrine"];
  onChange: (change: Partial<Pick<FortPlan, "garrison" | "doctrine">>) => void;
  onClose: () => void;
}) {
  const { fort, known, home, garrison, doctrine } = p;
  const militia = fort.militia.map((m) => `${known.troops[m.troop]?.name ?? m.troop} ${m.count}`);
  return (
    <Sheet title="Залога" onClose={p.onClose}>
      <section className="fb-army">
        <SquadPicker
          title="Твої загони"
          home={home}
          known={known}
          squads={garrison}
          most={rules.garrison.most}
          onSquads={(squads) => p.onChange({ garrison: squads })}
        />
        <p className="fb-hint">
          {garrison.length === 0 ? "Твоїх на стінах ще немає. " : "Хто саме тоді вдома, стане на стіни. "}
          Містяни стануть самі: {militia.join(", ")}.
        </p>
      </section>
      <section className="fb-army">
        <div className="fb-army-head">
          <h2>Як тримають замок</h2>
        </div>
        <div className="fb-doctrines">
          {strategyIds.map((d) => (
            <button
              key={d}
              type="button"
              className={d === doctrine ? "on" : ""}
              onClick={() => p.onChange({ doctrine: d })}
            >
              {doctrines[d].name}
            </button>
          ))}
        </div>
        <p className="fb-hint">{doctrines[doctrine].about} Залога вирішує сама, поки тебе немає.</p>
      </section>
    </Sheet>
  );
}
