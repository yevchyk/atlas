import type { BandNews } from "@atlas/battle/field";
import { drillText, traitOf } from "./band";
import { type Roster, veterans } from "./data";
import { Icon } from "./icons";

/** What the battle has changed for squads with names. */
export function BandNewsList({ news, known }: { news: readonly BandNews[]; known: Roster }) {
  // A new scar alone is a line, a name or a trait is an event.
  const small = (n: BandNews) => n.what === "wiser" && n.traits.length === 0 && n.rank === undefined;
  return (
    <ul className="fb-band-news">
      {[...news]
        .sort((a, b) => Number(small(a)) - Number(small(b)))
        .map((n) => {
          const url = known.portraits[n.troop];
          const troop = known.troops[n.troop]?.name ?? n.troop;
          const traits = n.traits.flatMap((id) => traitOf(id) ?? []);
          const told =
            n.what === "fallen"
              ? "Полягли до останнього. Імені більше ніхто не носитиме."
              : n.what === "named"
                ? `${troop} дістали ім'я.`
                : [
                    n.kills !== undefined && `Здолано ворогів: ${n.kills}.`,
                    n.rank !== undefined && `Тепер вони ${veterans.ranks[n.rank]?.name.toLowerCase()}.`,
                    n.scar && "Новий шрам.",
                  ]
                    .filter(Boolean)
                    .join(" ");
          return (
            <li key={`${n.what}-${n.name}`} className={small(n) ? "small" : n.what}>
              <span className="fb-band-face">
                {url && <img src={url} alt="" />}
                {n.what === "fallen" && <Icon name="skull" size={20} />}
              </span>
              <span>
                <strong>{n.name}</strong> {told && <small>{told}</small>}
                {traits.map((t) => (
                  <small key={t.id} className="trait">
                    <b>{t.name}</b>: {drillText(t.gives)}
                  </small>
                ))}
              </span>
            </li>
          );
        })}
    </ul>
  );
}
