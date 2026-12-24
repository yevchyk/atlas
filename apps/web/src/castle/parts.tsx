import type { CastleBuildingsView, Rarity } from "@atlas/shared";
import { Icon } from "../battle3d/icons";
import { Price, ResourceIcon } from "../ui/Resource";
import { duration } from "./BuildingSheet";
import "./household.css";

/** Blocks of the household that both the list and the town show. */

const rarityNames: Record<Rarity, string> = {
  common: "звичайна",
  rare: "рідкісна",
  epic: "епічна",
  legendary: "легендарна",
};

/** What the town hall has brought in, and the button that takes it. */
export function Treasury(p: {
  income: CastleBuildingsView["income"];
  /** Game time, milliseconds. */
  now: number;
  busy?: boolean | undefined;
  onCollect: () => void;
}) {
  const { income, now } = p;
  const gold = income.ready.gold ?? 0;
  const cap = income.caps.gold ?? 0;
  const stored = income.stored.gold ?? 0;
  return (
    <section className="hs-gold" aria-label="Скарбниця">
      <ResourceIcon id="gold" />
      <div>
        <b>{gold} золота</b>
        <span className="fb-bar">
          <i style={{ width: `${cap ? Math.min(100, (stored / cap) * 100) : 0}%` }} />
        </span>
        <small>
          {income.fullAt && Date.parse(income.fullAt) > now
            ? `${(income.perDay.gold ?? 0).toLocaleString("uk-UA")} на добу, повна через ${duration(Date.parse(income.fullAt) - now)}`
            : cap > 0 && (income.fullAt || stored >= cap)
              ? "Скарбниця повна"
              : "Ратуша ще нічого не дає"}
        </small>
      </div>
      <button type="button" className="fb-main" disabled={p.busy || gold < 1} onClick={p.onCollect}>
        Забрати
      </button>
    </section>
  );
}

/** Cards that can be hired in the castle's dwelling. */
export function Recruits(p: {
  offers: CastleBuildingsView["recruits"];
  busy?: boolean | undefined;
  onRecruit: (creature: string) => void;
}) {
  return (
    <ul className="hs-rows">
      {p.offers.map((offer) => (
        <li key={offer.creature}>
          <span className="hs-emblem">
            <Icon name="monster" size={22} />
          </span>
          <div>
            <b>{offer.name}</b>
            <small>
              {rarityNames[offer.rarity as Rarity] ?? offer.rarity}, {offer.perWeek} на тиждень
            </small>
            <Price of={offer.cost} />
          </div>
          <button
            type="button"
            className="fb-main"
            disabled={p.busy || offer.available < 1}
            onClick={() => p.onRecruit(offer.creature)}
            aria-label="Найняти"
          >
            {offer.available < 1 ? "Ще немає" : `Найняти · ${offer.available}`}
          </button>
        </li>
      ))}
    </ul>
  );
}
