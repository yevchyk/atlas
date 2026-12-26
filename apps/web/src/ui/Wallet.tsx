import { type Balances, type ResourceId, resourceIds } from "@atlas/shared";
import { useState } from "react";
import { resourceNames } from "../battle3d/words";
import { Herald } from "./Herald";
import { Purse } from "./Purse";
import { ResourceIcon } from "./Resource";
import "../battle3d/battle3d.css";
import "./ui.css";

const short = (n: number): string =>
  n >= 100_000 ? `${Math.floor(n / 1000)}к` : n >= 10_000 ? `${Math.floor(n / 100) / 10}к`.replace(".", ",") : `${n}`;

const always = ["gold", "wood", "ore"] as const satisfies readonly ResourceId[];

interface Props {
  balances: Balances | null;
  /** The page is the map itself: it shows the way to more. Elsewhere the map is opened. */
  onFind?: (id: ResourceId) => void;
}

/** What the player has: three everyday resources, and of the rare ones only those there are. A tap names them all. */
export function Wallet(p: Props) {
  return (
    <div className="ui-purse">
      <Coins {...p} />
      <Herald />
    </div>
  );
}

function Coins({ balances, onFind }: Props) {
  const [open, setOpen] = useState(false);
  // A newcomer who owns nothing yet has more to look at than three zeros.
  if (!balances || resourceIds.every((id) => balances[id] === 0)) return null;
  const rare = resourceIds.filter((id) => !(always as readonly string[]).includes(id) && balances[id] > 0);
  const seen = [...always, ...rare];
  return (
    <>
      <button
        type="button"
        className="ui-wallet"
        aria-label={`Скарбниця: ${seen.map((id) => `${resourceNames[id]} ${balances[id]}`).join(", ")}`}
        onClick={() => setOpen(true)}
      >
        {seen.map((id) => (
          <i key={id} data-goods={id}>
            <ResourceIcon id={id} />
            {short(balances[id])}
          </i>
        ))}
      </button>
      {open && <Purse balances={balances} onFind={onFind} onClose={() => setOpen(false)} />}
    </>
  );
}
