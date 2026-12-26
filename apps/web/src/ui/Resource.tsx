import { type Balances, type ResourceId, resourceIds } from "@atlas/shared";
import { wish } from "../battle3d/online/wish";
import { resourceNames } from "../battle3d/words";
import { signOf } from "./art";
import { ofGoods } from "./trouble";
import "../battle3d/battle3d.css";
import "./ui.css";

export function ResourceIcon({ id }: { id: ResourceId }) {
  return <img src={signOf(`res-${id}`) ?? ""} alt="" />;
}

/** What is not enough to pay a price. Nothing, while the purse is not known. */
export const lacking = (purse: Balances | null | undefined, cost: Partial<Record<ResourceId, number>>): ResourceId[] =>
  purse ? resourceIds.filter((id) => (cost[id] ?? 0) > purse[id]) : [];

/** Where a player looks for what they lack; the map shows the closest place that has it. */
export function Lack({ of }: { of: readonly ResourceId[] }) {
  if (of.length === 0) return null;
  const goods = of.some((id) => id !== "gold");
  return (
    <div className="ui-lack">
      <p>
        Бракує {of.map((id) => ofGoods[id]).join(", ")}.{" "}
        {goods
          ? "Шукай у скринях і копальнях, став аванпости, бий лігва."
          : "Золото дають скарбниця ратуші, скрині й перемоги."}
      </p>
      <button
        type="button"
        className="fb-quiet"
        onClick={() => {
          wish.find = [...of];
          location.hash = "#/";
        }}
      >
        На мапі
      </button>
    </div>
  );
}

/** A price or a reward: pictures with numbers, words for those who listen. With a purse, what is missing is red. */
export function Price({
  of,
  purse,
  sign = "",
}: {
  of: Partial<Record<ResourceId, number>>;
  purse?: Balances | null | undefined;
  /** Said before every number: a gain and not a price. */
  sign?: "+" | "";
}) {
  const short = lacking(purse, of);
  // Always in the same order, whatever order the server has sent.
  const list = resourceIds.map((id) => [id, of[id] ?? 0] as const).filter(([, n]) => n > 0);
  return (
    <span className="ui-price">
      {list.map(([id, n]) => (
        <span key={id} title={resourceNames[id]} className={short.includes(id) ? "lack" : undefined}>
          <ResourceIcon id={id} />
          {sign}
          {n.toLocaleString("uk-UA")}
        </span>
      ))}
    </span>
  );
}
