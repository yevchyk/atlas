import type { CreatureDraft } from "@atlas/shared";
import { abilityById, attackNames, elementNames, factionList, rarityNames, roleNames } from "./content";

interface Props {
  draft: CreatureDraft;
  artUrl?: string | null;
  author?: string;
  /** Season winner: golden frame and a badge. Stats stay the same. */
  winner?: { seasonName: string; place: number } | null;
}

/** How the card will look in the game. */
export function CardPreview({ draft, artUrl, author, winner }: Props) {
  const faction = factionList.find((f) => f.id === draft.faction)?.name;
  return (
    <article className={`card-preview rarity-${draft.rarity ?? "common"}${winner ? " winner" : ""}`}>
      {winner && (
        <p className="winner-badge">
          🏆 {winner.place} місце · {winner.seasonName}
        </p>
      )}
      <div className="card-art">{artUrl ? <img src={artUrl} alt="" /> : <span className="muted">Без арту</span>}</div>
      <h3>{draft.name?.trim() || "Без імені"}</h3>
      <p className="muted">
        {[
          draft.rarity && rarityNames[draft.rarity],
          faction,
          draft.element && elementNames[draft.element],
          draft.role && roleNames[draft.role],
          draft.attack && attackNames[draft.attack],
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p className="card-stats">
        ❤ {draft.stats?.hp ?? "—"} ⚔ {draft.stats?.attack ?? "—"} 🛡 {draft.stats?.defense ?? "—"} ➶{" "}
        {draft.stats?.speed ?? "—"}
      </p>
      {(draft.abilities ?? []).length > 0 && (
        <p>{(draft.abilities ?? []).map((id) => abilityById.get(id)?.name ?? id).join(", ")}</p>
      )}
      {draft.lore && <p className="card-lore">{draft.lore}</p>}
      {author && <p className="muted">Автор: {author}</p>}
    </article>
  );
}
