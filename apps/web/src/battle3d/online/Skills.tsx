import { type Gift, giftText, type LeaderView, type SpellId } from "@atlas/shared";
import { rules } from "../data";
import { Icon } from "../icons";
import "./skills.css";

const spellName = (id: SpellId) => rules.spells[id]?.name ?? id;
export const giftBy = (id: string | null | undefined): Gift | null => (id ? (rules.gifts[id] ?? null) : null);

/** What a leader can do: the gift in words, the spells as signs. */
export function Skills({
  of,
  level,
  name,
}: {
  of: Pick<LeaderView, "gift" | "spells" | "nextSpell">;
  level: number;
  /** Whose skills these are, where nothing else says it. */
  name?: string | undefined;
}) {
  const gift = giftBy(of.gift);
  return (
    <div className="ld-skills">
      {gift && (
        <p>
          {name && `Веде ${name}. `}
          <b>{gift.name}.</b> {giftText(gift, level)}
        </p>
      )}
      <ul className="ld-spells" aria-label="Чари">
        {of.spells.map((s) => (
          <li key={s} title={spellName(s)}>
            <Icon name={s} size={26} />
            <span className="ui-unseen">{spellName(s)}</span>
          </li>
        ))}
        {of.nextSpell && (
          <li className="later" title={`${spellName(of.nextSpell.spell)}, з рівня ${of.nextSpell.level}`}>
            <Icon name={of.nextSpell.spell} size={26} />
            <small>рів. {of.nextSpell.level}</small>
            <span className="ui-unseen">{spellName(of.nextSpell.spell)}</span>
          </li>
        )}
      </ul>
    </div>
  );
}
