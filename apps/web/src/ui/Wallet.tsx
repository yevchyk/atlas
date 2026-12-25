import { type Balances, type ResourceId, resourceIds } from "@atlas/shared";
import { resourceNames } from "../battle3d/words";
import { Herald } from "./Herald";
import { ResourceIcon } from "./Resource";
import "../battle3d/battle3d.css";
import "./ui.css";

const short = (n: number): string =>
  n >= 100_000 ? `${Math.floor(n / 1000)}к` : n >= 10_000 ? `${Math.floor(n / 100) / 10}к`.replace(".", ",") : `${n}`;

const always = ["gold", "wood", "ore"] as const satisfies readonly ResourceId[];

/** What the player has: three everyday resources, and of the rare ones only those there are. */
export function Wallet({ balances }: { balances: Balances | null }) {
  return (
    <div className="ui-purse">
      <Coins balances={balances} />
      <Herald />
    </div>
  );
}

function Coins({ balances }: { balances: Balances | null }) {
  // A newcomer who owns nothing yet has more to look at than three zeros.
  if (!balances || resourceIds.every((id) => balances[id] === 0)) return null;
  const rare = resourceIds.filter((id) => !(always as readonly string[]).includes(id) && balances[id] > 0);
  return (
    <ul className="ui-wallet" aria-label="Ресурси">
      {[...always, ...rare].map((id) => (
        <li key={id} data-goods={id} title={`${resourceNames[id]}: ${balances[id].toLocaleString("uk-UA")}`}>
          <ResourceIcon id={id} />
          <span aria-hidden="true">{short(balances[id])}</span>
        </li>
      ))}
    </ul>
  );
}
