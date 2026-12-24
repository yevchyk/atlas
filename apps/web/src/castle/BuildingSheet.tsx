import type { Balances, BuildingStatus } from "@atlas/shared";
import type { ReactNode } from "react";
import { Icon } from "../battle3d/icons";
import { buildingOf } from "../battle3d/portraits";
import { sceneOf } from "../ui/art";
import { Levels } from "../ui/HouseTile";
import { Lack, lacking, Price } from "../ui/Resource";
import { Sheet } from "../ui/Sheet";
import "./household.css";

const problemText: Record<NonNullable<BuildingStatus["problem"]>, string> = {
  unknown_building: "Недоступна",
  max_level: "Найвищий рівень",
  requirements: "Потрібні інші будівлі",
  busy: "Будівельники зайняті",
  already_building: "Будується",
};

/** Signs of buildings that have no painting yet. */
export const emblems: Record<string, string> = {
  "town-hall": "castle",
  storage: "chest",
  market: "scales",
  infirmary: "regrowth",
};

export function duration(ms: number): string {
  if (ms <= 0) return "готово";
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `${minutes} хв`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return minutes % 60 === 0 ? `${hours} год` : `${hours} год ${minutes % 60} хв`;
  return `${Math.round(hours / 24)} дн`;
}

/** How much of a construction is behind, 0..1. */
export const shareDone = (c: NonNullable<BuildingStatus["construction"]>, now: number): number =>
  1 - (Date.parse(c.finishesAt) - now) / Math.max(1, Date.parse(c.finishesAt) - Date.parse(c.startedAt));

/** One building of the castle in full: what it gives, what its next level costs, what is being built. Pure view. */
export function BuildingSheet(p: {
  building: BuildingStatus;
  /** Game time, milliseconds. */
  now: number;
  nameOf: (id: string) => string;
  busy?: boolean | undefined;
  /** What the player has: a price out of reach says so before it is tried. */
  purse?: Balances | null | undefined;
  onBuild: (building: string) => void;
  onCancel: (building: string) => void;
  onRepair: (building: string) => void;
  onClose: () => void;
  /** What this building does right now: the treasury, the market, those who wait to be hired. */
  children?: ReactNode;
}) {
  const { building, now, busy } = p;
  const { construction, next, damaged } = building;
  // Inside the market one stands at the counter, not in front of the house.
  const picture = (building.level > 0 && building.id === "market" && sceneOf("market")) || buildingOf(building.id);
  const missing = Object.entries(building.missing);
  const cost = damaged ? (building.repairCost ?? {}) : construction || building.problem ? {} : (next?.cost ?? {});
  const short = lacking(p.purse, cost);
  const actions = damaged ? (
    <button
      type="button"
      className="fb-main wide"
      disabled={busy || short.length > 0}
      onClick={() => p.onRepair(building.id)}
    >
      Відремонтувати
    </button>
  ) : construction ? (
    <button type="button" className="fb-quiet wide" disabled={busy} onClick={() => p.onCancel(building.id)}>
      Скасувати будівництво
    </button>
  ) : next ? (
    <button
      type="button"
      className="fb-main wide"
      disabled={busy || building.problem !== null || short.length > 0}
      onClick={() => p.onBuild(building.id)}
    >
      {building.problem ? problemText[building.problem] : building.level === 0 ? "Збудувати" : "Покращити"}
    </button>
  ) : null;
  return (
    <Sheet
      title={building.name}
      art={
        picture ? (
          <img src={picture} alt="" className={building.level > 0 ? "" : "unbuilt"} />
        ) : (
          <span className="ui-house-sign">
            <Icon name={emblems[building.id] ?? "house"} size={72} />
          </span>
        )
      }
      aside={<Levels level={building.level} most={building.maxLevel} />}
      actions={actions}
      onClose={p.onClose}
    >
      {p.children}
      <p>{building.description}</p>
      {damaged && <p className="hs-bad">Пошкоджена, не працює до ремонту.</p>}
      {missing.length > 0 && (
        <p className="hs-needs">Потрібно: {missing.map(([id, level]) => `${p.nameOf(id)} ${level}`).join(", ")}</p>
      )}
      {construction && (
        <div className="hs-works">
          <b>
            Будується рівень {construction.level}: {duration(Date.parse(construction.finishesAt) - now)}
          </b>
          <span className="fb-bar">
            <i style={{ width: `${Math.min(100, Math.max(0, shareDone(construction, now) * 100))}%` }} />
          </span>
        </div>
      )}
      {damaged ? (
        <Bill cost={building.repairCost ?? {}} purse={p.purse} />
      ) : (
        next && !construction && <Bill cost={next.cost} purse={p.purse} minutes={next.minutes} />
      )}
      <Lack of={short} />
      {!next && !damaged && !construction && <p className="fb-hint">Вищого рівня немає.</p>}
    </Sheet>
  );
}

function Bill(p: { cost: Parameters<typeof Price>[0]["of"]; purse: Balances | null | undefined; minutes?: number }) {
  return (
    <div className="ui-bill">
      <Price of={p.cost} purse={p.purse} />
      {p.minutes !== undefined && (
        <span>
          <Icon name="time" size={18} />
          {duration(p.minutes * 60_000)}
        </span>
      )}
    </div>
  );
}
