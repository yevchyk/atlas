import type { Balances, ResourceId } from "@atlas/shared";
import type { ReactNode } from "react";
import { resourceNames } from "../battle3d/words";
import { signOf } from "./art";
import "../battle3d/battle3d.css";
import "./ui.css";

/** Small drawings with a light and a dark side, so that they read on dark glass at the size of a letter. */
const drawings: Record<ResourceId, ReactNode> = {
  gold: (
    <>
      <circle cx="12" cy="12" r="9" fill="#c98f2c" />
      <circle cx="11.3" cy="11.3" r="7.6" fill="#f2c75c" />
      <path d="M11.3 6.8l1.4 3 3.2.4-2.4 2.2.7 3.2-2.9-1.6-2.9 1.6.7-3.2-2.4-2.2 3.2-.4z" fill="#b87a1e" />
    </>
  ),
  wood: (
    <>
      <path d="M4 14l11-9 5 3-11 9z" fill="#a9703c" />
      <path d="M4 14l5 3v4l-5-3z" fill="#6d4323" />
      <path d="M9 17l11-9v4L9 21z" fill="#84552d" />
      <ellipse cx="6.5" cy="17.4" rx="1.5" ry="1.9" fill="#d9ab70" transform="rotate(-28 6.5 17.4)" />
    </>
  ),
  ore: (
    <>
      <path d="M3 17l3-8 6-4 6 3 3 9-5 3H7z" fill="#6f7f87" />
      <path d="M6 9l6-4 6 3-5 4z" fill="#aebcc2" />
      <path d="M13 12l5-4 3 9-5 3z" fill="#52616a" />
      <path d="M8 13l2.5 1L9 16.5z" fill="#e39a5a" />
    </>
  ),
  mercury: (
    <>
      <path d="M12 3c4 5.4 6 8.4 6 11.4a6 6 0 0 1-12 0C6 11.4 8 8.4 12 3z" fill="#9fb2c4" />
      <path d="M9.5 11c-1 1.7-1.4 3.2-.5 4.8" stroke="#eef5fa" strokeWidth="1.7" fill="none" />
    </>
  ),
  sulfur: (
    <>
      <path d="M5 19l2-9 4-5 2 6-1 8z" fill="#e3c936" />
      <path d="M12 19l1-8 4-4 2 12z" fill="#b99b1e" />
      <path d="M7 10l4-5 2 6z" fill="#f6e681" />
    </>
  ),
  crystal: (
    <>
      <path d="M8 21L5 11l4-8 4 8-1 10z" fill="#59b9d6" />
      <path d="M12 21l1-10 4-4 2 6-3 8z" fill="#2f7f9f" />
      <path d="M5 11l4-8v18z" fill="#a9e3f2" />
    </>
  ),
  gems: (
    <>
      <path d="M4 9l4-5h8l4 5-8 11z" fill="#c2452d" />
      <path d="M4 9l4-5 4 5z" fill="#ef8d74" />
      <path d="M12 9l4-5 4 5-8 11z" fill="#93301e" />
    </>
  ),
};

export function ResourceIcon({ id }: { id: ResourceId }) {
  const url = signOf(`res-${id}`);
  if (url) return <img src={url} alt="" />;
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {drawings[id]}
    </svg>
  );
}

const short = (n: number): string =>
  n >= 100_000 ? `${Math.floor(n / 1000)}к` : n >= 10_000 ? `${Math.floor(n / 100) / 10}к`.replace(".", ",") : `${n}`;

const always = ["gold", "wood", "ore"] as const satisfies readonly ResourceId[];

/** What the player has: three everyday resources, and of the rare ones only those there are. */
export function Wallet({ balances }: { balances: Balances | null }) {
  if (!balances) return null;
  const rare = (Object.keys(drawings) as ResourceId[]).filter(
    (id) => !(always as readonly string[]).includes(id) && balances[id] > 0,
  );
  return (
    <ul className="ui-wallet" aria-label="Ресурси">
      {[...always, ...rare].map((id) => (
        <li key={id} title={`${resourceNames[id]}: ${balances[id].toLocaleString("uk-UA")}`}>
          <ResourceIcon id={id} />
          <span aria-hidden="true">{short(balances[id])}</span>
        </li>
      ))}
    </ul>
  );
}

/** What is not enough to pay a price. Nothing, while the purse is not known. */
export const lacking = (purse: Balances | null | undefined, cost: Partial<Record<ResourceId, number>>): ResourceId[] =>
  purse ? (Object.keys(drawings) as ResourceId[]).filter((id) => (cost[id] ?? 0) > purse[id]) : [];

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
  const list = (Object.keys(drawings) as ResourceId[]).map((id) => [id, of[id] ?? 0] as const).filter(([, n]) => n > 0);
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
