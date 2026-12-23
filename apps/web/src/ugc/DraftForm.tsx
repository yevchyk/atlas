import { type CreatureDraft, checkDraft, type DraftProblem } from "@atlas/shared";
import type { ReactNode } from "react";
import {
  abilityList,
  attackNames,
  draftContext,
  elementNames,
  factionList,
  rarityNames,
  roleNames,
  ugcRules,
} from "./content";

interface Props {
  draft: CreatureDraft;
  onChange: (draft: CreatureDraft) => void;
}

type StatKey = "hp" | "attack" | "defense" | "speed";
const stats: { key: StatKey; label: string; min: number; max: number; step: number; start: number }[] = [
  { key: "hp", label: "HP", min: 10, max: 200, step: 10, start: 40 },
  { key: "attack", label: "Атака", min: 0, max: 20, step: 1, start: 2 },
  { key: "defense", label: "Захист", min: 0, max: 20, step: 1, start: 2 },
  { key: "speed", label: "Швидкість", min: 1, max: 10, step: 1, start: 2 },
];

export const emptyDraft = (): CreatureDraft => ({
  stats: { hp: 40, attack: 2, defense: 2, speed: 2 },
  abilities: [],
  rarity: "common",
});

function Choice({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: string | undefined;
  options: Record<string, string>;
  onPick: (id: string) => void;
}) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      {Object.entries(options).map(([id, name]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onPick(id)}>
          {name}
        </button>
      ))}
    </fieldset>
  );
}

const Problems = ({ list, field }: { list: DraftProblem[]; field: DraftProblem["field"] }): ReactNode =>
  list
    .filter((p) => p.field === field)
    .map((p) => (
      <p key={p.message} className="error">
        {p.message}
      </p>
    ));

/** The creature form with a live point budget. Used by the card creator and its Lab sandbox. */
export function DraftForm({ draft, onChange }: Props) {
  const check = checkDraft(draft, draftContext);
  const set = (patch: Partial<CreatureDraft>) => onChange({ ...draft, ...patch });
  const chosen = draft.abilities ?? [];
  const over = check.budget !== null && check.cost > check.budget;
  const share = check.budget ? Math.min(100, (check.cost / check.budget) * 100) : 0;

  const toggleAbility = (id: string) => {
    if (chosen.includes(id)) set({ abilities: chosen.filter((a) => a !== id) });
    else if (chosen.length < ugcRules.abilities.max) set({ abilities: [...chosen, id] });
  };

  const rarityOptions = Object.fromEntries(ugcRules.allowedRarities.map((r) => [r, rarityNames[r] ?? r]));

  return (
    <div className="draft-form">
      <div className={`budget${over ? " over" : ""}`} aria-live="polite">
        <div className="budget-bar">
          <div style={{ width: `${share}%` }} />
        </div>
        <span>
          Бюджет: <strong>{check.cost}</strong>
          {check.budget !== null && <> з {check.budget}</>} очок (характеристики {check.statCost}, здібності{" "}
          {check.abilityCost})
        </span>
      </div>

      <label>
        Ім'я
        <input
          value={draft.name ?? ""}
          maxLength={ugcRules.text.nameMax}
          onChange={(event) => set({ name: event.target.value })}
        />
      </label>
      <Problems list={check.problems} field="name" />

      <label>
        Легенда
        <textarea
          rows={3}
          value={draft.lore ?? ""}
          maxLength={ugcRules.text.loreMax}
          onChange={(event) => set({ lore: event.target.value })}
        />
      </label>
      <Problems list={check.problems} field="lore" />

      <Choice
        label="Фракція"
        value={draft.faction}
        options={Object.fromEntries(factionList.map((f) => [f.id, f.name]))}
        onPick={(faction) => set({ faction })}
      />
      <Problems list={check.problems} field="faction" />
      <Choice
        label="Рідкісність"
        value={draft.rarity}
        options={rarityOptions}
        onPick={(rarity) => set({ rarity: rarity as CreatureDraft["rarity"] })}
      />
      <Problems list={check.problems} field="rarity" />
      <Choice
        label="Стихія"
        value={draft.element}
        options={elementNames}
        onPick={(element) => set({ element: element as CreatureDraft["element"] })}
      />
      <Problems list={check.problems} field="element" />
      <Choice
        label="Роль"
        value={draft.role}
        options={roleNames}
        onPick={(role) => set({ role: role as CreatureDraft["role"] })}
      />
      <Problems list={check.problems} field="role" />
      <Choice
        label="Атака"
        value={draft.attack}
        options={attackNames}
        onPick={(attack) => set({ attack: attack as CreatureDraft["attack"] })}
      />
      <Problems list={check.problems} field="attack" />

      <fieldset className="stats">
        <legend>Характеристики</legend>
        {stats.map((s) => {
          const value = draft.stats?.[s.key] ?? s.start;
          const change = (next: number) =>
            set({ stats: { ...draft.stats, [s.key]: Math.max(s.min, Math.min(s.max, next)) } });
          return (
            <div key={s.key} className="stepper">
              <span>{s.label}</span>
              <button type="button" aria-label={`${s.label} менше`} onClick={() => change(value - s.step)}>
                −
              </button>
              <strong>{value}</strong>
              <button type="button" aria-label={`${s.label} більше`} onClick={() => change(value + s.step)}>
                +
              </button>
            </div>
          );
        })}
      </fieldset>
      <Problems list={check.problems} field="stats" />

      <fieldset className="abilities">
        <legend>
          Здібності ({chosen.length} з {ugcRules.abilities.max})
        </legend>
        {abilityList
          .filter((a) => a.id !== draft.heroAbility)
          .map((a) => (
            <button
              key={a.id}
              type="button"
              className="ability-pick"
              aria-pressed={chosen.includes(a.id)}
              onClick={() => toggleAbility(a.id)}
            >
              <strong>{a.name}</strong> · {a.cost} очок
              <br />
              <span className="muted">{a.description}</span>
            </button>
          ))}
      </fieldset>
      <Problems list={check.problems} field="abilities" />

      <label>
        Геройська здібність (не з бюджету)
        <select
          value={draft.heroAbility ?? ""}
          onChange={(event) => {
            const heroAbility = event.target.value || undefined;
            set({ heroAbility, abilities: chosen.filter((a) => a !== heroAbility) });
          }}
        >
          <option value="">Немає</option>
          {abilityList.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <Problems list={check.problems} field="heroAbility" />
    </div>
  );
}
