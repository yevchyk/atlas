import { type Balances, type ResourceId, resourceIds } from "@atlas/shared";
import { resourceNames } from "../battle3d/words";
import { signOf } from "./art";
import "../battle3d/battle3d.css";
import "./ui.css";

export function ResourceIcon({ id }: { id: ResourceId }) {
  return <img src={signOf(`res-${id}`) ?? ""} alt="" />;
}

const short = (n: number): string =>
  n >= 100_000 ? `${Math.floor(n / 1000)}к` : n >= 10_000 ? `${Math.floor(n / 100) / 10}к`.replace(".", ",") : `${n}`;

const always = ["gold", "wood", "ore"] as const satisfies readonly ResourceId[];

/** What the player has: three everyday resources, and of the rare ones only those there are. */
export function Wallet({ balances }: { balances: Balances | null }) {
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

/** What is not enough to pay a price. Nothing, while the purse is not known. */
export const lacking = (purse: Balances | null | undefined, cost: Partial<Record<ResourceId, number>>): ResourceId[] =>
  purse ? resourceIds.filter((id) => (cost[id] ?? 0) > purse[id]) : [];

/** Where a player looks for what they lack. */
export function Lack({ of }: { of: readonly ResourceId[] }) {
  if (of.length === 0) return null;
  const goods = of.some((id) => id !== "gold");
  return (
    <p className="fb-hint">
      Бракує: {of.map((id) => resourceNames[id]).join(", ")}.{" "}
      {goods
        ? "Шукай у скринях і копальнях на мапі, став аванпости, бий лігва."
        : "Золото дають скарбниця ратуші, скрині й перемоги."}
    </p>
  );
}

/** A price or a reward: pictures with numbers, words for those who listen. With a purse, what is missing is red. */
export function Price({ of, purse }: { of: Partial<Record<ResourceId, number>>; purse?: Balances | null | undefined }) {
  const short = lacking(purse, of);
  // Always in the same order, whatever order the server has sent.
  const list = resourceIds.map((id) => [id, of[id] ?? 0] as const).filter(([, n]) => n > 0);
  return (
    <span className="ui-price">
      {list.map(([id, n]) => (
        <span key={id} title={resourceNames[id]} className={short.includes(id) ? "lack" : undefined}>
          <ResourceIcon id={id} />
          {n.toLocaleString("uk-UA")}
        </span>
      ))}
    </span>
  );
}
