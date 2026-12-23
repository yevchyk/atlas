import { type Balances, type CastleBuildingsView, marketQuote, type ResourceId } from "@atlas/shared";
import { useState } from "react";
import { Icon } from "../battle3d/icons";
import { resourceNames } from "../battle3d/words";
import { ResourceIcon } from "../ui/Resource";

export interface Trade {
  give: ResourceId;
  amount: number;
  take: ResourceId;
}

const all = Object.keys(resourceNames) as ResourceId[];

function Choice(p: { label: string; value: ResourceId; not: ResourceId; onPick: (id: ResourceId) => void }) {
  return (
    <div className="hs-choice" role="radiogroup" aria-label={p.label}>
      <small>{p.label}</small>
      <div>
        {all.map((id) => (
          // biome-ignore lint/a11y/useSemanticElements: a palette of pictures, not dots with labels
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={id === p.value}
            aria-label={resourceNames[id]}
            title={resourceNames[id]}
            className={id === p.value ? "on" : ""}
            disabled={id === p.not}
            onClick={() => p.onPick(id)}
          >
            <ResourceIcon id={id} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** One resource for another at the rate of the market. */
export function Market(p: {
  market: CastleBuildingsView["market"];
  balances: Balances | null;
  busy?: boolean;
  onTrade: (trade: Trade) => void;
}) {
  const { market, balances } = p;
  const [trade, setTrade] = useState<Trade>({ give: "wood", amount: 10, take: "gold" });
  const { give, amount, take } = trade;
  const step = give === "gold" ? 100 : 5;
  const set = (next: number) => setTrade({ ...trade, amount: Math.max(1, Math.floor(next) || 1) });
  const quote = marketQuote(market.values, market.rate, give, amount, take);
  const short = balances !== null && balances[give] < amount;
  return (
    <div className="hs-market">
      <Choice label="Віддаєш" value={give} not={take} onPick={(id) => setTrade({ ...trade, give: id })} />
      <Choice label="Береш" value={take} not={give} onPick={(id) => setTrade({ ...trade, take: id })} />
      <div className="hs-deal">
        <span className="hs-amount">
          <button type="button" aria-label="Менше" onClick={() => set(amount - step)}>
            <Icon name="minus" size={18} />
          </button>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            aria-label="Скільки віддати"
            value={amount}
            onChange={(e) => set(Number(e.target.value))}
          />
          <button type="button" aria-label="Більше" onClick={() => set(amount < step ? step : amount + step)}>
            <Icon name="plus" size={18} />
          </button>
        </span>
        <span className="hs-gets" role="status">
          <ResourceIcon id={take} />
          <b>{quote.toLocaleString("uk-UA")}</b>
        </span>
        <button
          type="button"
          className="fb-main"
          disabled={p.busy || quote < 1 || short}
          onClick={() => p.onTrade(trade)}
        >
          Обміняти
        </button>
      </div>
      <small className="fb-hint">
        {short
          ? `Стільки немає: ${resourceNames[give].toLowerCase()} ${balances[give].toLocaleString("uk-UA")}.`
          : `Ринок бере ${100 - Math.round(market.rate * 100)}% ціни собі. Кращий ринок бере менше.`}
      </small>
    </div>
  );
}
