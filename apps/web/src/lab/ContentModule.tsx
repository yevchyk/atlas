import { type Ability, abilitySchema, type Creature, creatureCost, creatureSchema, rarityBudget } from "@atlas/shared";
import abilitiesJson from "../../../../content/abilities.json";

const creatureFiles = import.meta.glob("../../../../content/creatures/*.json", { eager: true, import: "default" });

const abilities: Ability[] = abilitiesJson.map((a) => abilitySchema.parse(a));
const abilityById = new Map(abilities.map((a) => [a.id, a]));
const creatures: Creature[] = Object.values(creatureFiles).map((c) => creatureSchema.parse(c));

export function ContentModule() {
  return (
    <table className="grid">
      <thead>
        <tr>
          <th>Істота</th>
          <th>Роль</th>
          <th>Рідкісність</th>
          <th>HP / атака / захист / швидкість</th>
          <th>Здібності</th>
          <th>Очки</th>
        </tr>
      </thead>
      <tbody>
        {creatures.map((c) => (
          <tr key={c.id}>
            <td>{c.name}</td>
            <td>{c.role}</td>
            <td>{c.rarity}</td>
            <td>
              {c.stats.hp} / {c.stats.attack} / {c.stats.defense} / {c.stats.speed}
            </td>
            <td>{c.abilities.map((id) => abilityById.get(id)?.name ?? id).join(", ")}</td>
            <td>
              {creatureCost(c, abilityById)} з {rarityBudget[c.rarity]}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
