import {
  billOf,
  type Fighter,
  fairPrice,
  fullSquad,
  headsFor,
  type PointsBook,
  pointRulesSchema,
  type Troop,
  type TroopTraitId,
  troopTraitIds,
} from "@atlas/shared";
import { useState } from "react";
import pointsJson from "../../../../content/battle/points.json";
import { rules, troopList } from "../battle3d/data";
import { traits } from "../battle3d/words";

const book: PointsBook = { points: pointRulesSchema.parse(pointsJson), damage: rules.damage, skills: rules.skills };

const attacks: Record<Troop["attack"], string> = {
  melee: "врукопаш",
  ranged: "стріляє",
  "magic-area": "чари по місцю",
  piercing: "простромлює",
  assassin: "по найслабших",
};
const sliders = [
  { id: "hp", name: "Життя одного", min: 5, max: 2500 },
  { id: "power", name: "Удар", min: 1, max: 40 },
  { id: "defense", name: "Захист", min: 0, max: 20 },
  { id: "speed", name: "Хід", min: 0, max: 14 },
] as const;
const words: Record<string, string> = {
  life: "Життя",
  blow: "Удар",
  defense: "Захист",
  pace: "Хід",
  attack: "Як б'є",
  guns: "Гармата",
  skill: "Уміння",
};

/** Draw somebody new and see at once what they cost, how many make a squad and how many a building gives in a week. */
export function PointsModule() {
  const [who, setWho] = useState<Fighter>(troopList[0] as Troop);
  const change = (next: Partial<Fighter>) => setWho((old) => ({ ...old, ...next }));
  const switchTrait = (id: TroopTraitId) =>
    change({ traits: who.traits.includes(id) ? who.traits.filter((t) => t !== id) : [...who.traits, id] });

  const count = fullSquad(who, book, 200);
  const { points, lines } = billOf({ ...who, count }, book);
  const fair = fairPrice(who, book.points);
  const off = Math.round((100 * points) / fair) - 100;

  return (
    <div className="lab-points">
      <label>
        За зразок:{" "}
        <select onChange={(e) => setWho(troopList[Number(e.target.value)] as Troop)}>
          {troopList.map((t, i) => (
            <option key={t.id} value={i}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {sliders.map(({ id, name, min, max }) => (
        <label key={id}>
          {name}: <b>{who[id]}</b>
          <input
            type="range"
            min={min}
            max={max}
            value={who[id]}
            onChange={(e) => change({ [id]: Number(e.target.value) })}
          />
        </label>
      ))}
      <label>
        Як б'є:{" "}
        <select value={who.attack} onChange={(e) => change({ attack: e.target.value as Troop["attack"] })}>
          {Object.entries(attacks).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Уміння:{" "}
        <select value={who.skill ?? ""} onChange={(e) => change({ skill: e.target.value || undefined })}>
          <option value="">немає</option>
          {Object.entries(rules.skills).map(([id, skill]) => (
            <option key={id} value={id}>
              {skill.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>Риси</legend>
        {troopTraitIds.map((id) => (
          <label key={id}>
            <input type="checkbox" checked={who.traits.includes(id)} onChange={() => switchTrait(id)} />{" "}
            {traits[id].name}
          </label>
        ))}
        <label>
          <input type="checkbox" checked={who.lone} onChange={() => change({ lone: who.lone ? undefined : true })} />{" "}
          Сам за загін
        </label>
      </fieldset>

      <p>
        <strong>
          {who.lone ? "Одинак" : `Повний загін: ${count}`}, {points} балів
        </strong>{" "}
        {who.lone ? "" : `(${(points / count).toFixed(1).replace(".", ",")} за одного)`}
      </p>
      {Math.abs(off) > book.points.spread && (
        <p role="alert">
          {off > 0 ? "Задорого" : "Задешево"}: має бути близько {fair} балів, а виходить {off > 0 ? "+" : ""}
          {off}%.
        </p>
      )}
      {!who.lone && (
        <p>
          Будівля дає на тиждень, якщо в ній лише вони:{" "}
          {book.points.week.map((w) => headsFor({ count, points }, w)).join(" / ")}
        </p>
      )}
      <table>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id}>
              <th scope="row">{words[l.id] ?? traits[l.id as TroopTraitId].name}</th>
              <td>×{(l.percent / 100).toFixed(2).replace(".", ",")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
