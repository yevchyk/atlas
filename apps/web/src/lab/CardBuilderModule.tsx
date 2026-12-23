import { type CreatureDraft, checkDraft } from "@atlas/shared";
import { useState } from "react";
import { draftContext } from "../ugc/content";
import { DraftForm, emptyDraft } from "../ugc/DraftForm";

const sample: CreatureDraft = {
  name: "Дністровий рак-вартовий",
  lore: "Живе під кручами Дністра й стереже броди від чужинців.",
  faction: "grove-wardens",
  element: "water",
  role: "tank",
  attack: "melee",
  rarity: "common",
  stats: { hp: 60, attack: 3, defense: 4, speed: 2 },
  abilities: ["shield-wall"],
};

/** The card builder without a server: live budget, rules from content/ugc/rules.json. */
export function CardBuilderModule() {
  const [draft, setDraft] = useState<CreatureDraft>(sample);
  const check = checkDraft(draft, draftContext);
  return (
    <div className="lab-preview">
      <p>
        <button type="button" onClick={() => setDraft(sample)}>
          Приклад
        </button>{" "}
        <button type="button" onClick={() => setDraft(emptyDraft())}>
          Порожня
        </button>{" "}
        <button
          type="button"
          onClick={() => setDraft({ ...sample, stats: { hp: 120, attack: 6, defense: 6, speed: 4 } })}
        >
          Понад бюджет
        </button>
      </p>
      <DraftForm draft={draft} onChange={setDraft} />
      <p>{check.complete ? "✓ Чернетку можна подавати." : `Ще ${check.problems.length} зауважень.`}</p>
    </div>
  );
}
