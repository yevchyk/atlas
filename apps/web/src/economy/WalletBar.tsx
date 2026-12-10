import { resources, useWallet } from "./wallet";

/** One line of the player's resources. Real icons arrive with Codex's art (icon-* ids in the manifest). */
export function WalletBar() {
  const balances = useWallet();
  if (!balances) return null;
  return (
    <ul className="wallet-bar" aria-label="Ресурси">
      {resources.map((resource) => (
        <li key={resource.id} className={resource.tier === "rare" ? "rare" : undefined}>
          <span className="muted">{resource.name}</span>{" "}
          <strong>{balances[resource.id].toLocaleString("uk-UA")}</strong>
        </li>
      ))}
    </ul>
  );
}
