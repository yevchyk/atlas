import { type FortPlan, type FortView, strategyIds } from "@atlas/battle/field";
import type { ReactNode } from "react";
import { Sheet } from "../../ui/Sheet";
import type { Roster } from "../data";
import { Faces } from "../Faces";
import { doctrines } from "../words";

/** Who stands on the walls while the owner sleeps, and how they fight. */
export function Garrison(p: {
  fort: FortView;
  known: Roster;
  garrison: FortView["garrison"];
  /** Where the squads are moved between heroes and the castle. */
  board?: ReactNode;
  doctrine: FortPlan["doctrine"];
  onChange: (change: Pick<FortPlan, "doctrine">) => void;
  onClose: () => void;
}) {
  const { fort, known, garrison, doctrine } = p;
  const militia = fort.militia.map((m) => `${known.troops[m.troop]?.name ?? m.troop} ${m.count}`);
  return (
    <Sheet title="Залога" onClose={p.onClose}>
      <section className="fb-army">
        {p.board ?? <Faces squads={garrison} known={known} side="own" />}
        <p className="fb-hint">
          В облогу на стіни стають загони замку. Хто з героєм, той не боронить. Містяни стануть самі:{" "}
          {militia.join(", ")}.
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
