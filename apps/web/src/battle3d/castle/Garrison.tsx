import { type FortPlan, type FortView, strategyIds } from "@atlas/battle/field";
import type { Army } from "@atlas/shared";
import { Sheet } from "../../ui/Sheet";
import { many } from "../../ui/words";
import { type Roster, fortRules as rules } from "../data";
import { Faces } from "../Faces";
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
          title="На стіни"
          say="Торкнись загону, щоб поставити його на стіни"
          home={home}
          known={known}
          squads={garrison}
          most={rules.garrison.most}
          onSquads={(squads) => p.onChange({ garrison: squads })}
        />
        <p className="fb-hint">
          На стінах місце для {many(rules.garrison.most, ["загону", "загонів", "загонів"])}, решта спить. Містяни
          стануть самі: {militia.join(", ")}.
        </p>
      </section>
      {fort.bands.length > 0 && (
        <section className="fb-army">
          <div className="fb-army-head">
            <h2>Проти орди стануть і вони</h2>
          </div>
          <Faces
            squads={fort.bands.map(({ troop, count, band }) => ({ troop, count, name: band.name }))}
            known={known}
            side="own"
          />
          <p className="fb-hint">Іменні загони, які вдома. В облогу їх не пускають: там гинуть насправді.</p>
        </section>
      )}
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
