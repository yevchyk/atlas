import type { BandNews } from "@atlas/battle/field";
import type { BandView, FallenBand } from "@atlas/shared";
import { useState } from "react";
import { BigCard } from "./BigCard";
import { drillText, faceOfBand, Scars, Stripes, storyOf, traitOf } from "./band";
import { type Roster, veterans } from "./data";
import { Icon } from "./icons";

/** The player's squads with names: large cards, and those who are no more. */
export function Bands(p: {
  bands: readonly BandView[];
  fallen: readonly FallenBand[];
  known: Roster;
  busy?: boolean | undefined;
  onBreakUp?: ((id: string) => void) | undefined;
}) {
  const { bands, fallen, known } = p;
  const [open, setOpen] = useState<string | null>(null);
  const shown = bands.find((b) => b.id === open);
  if (bands.length === 0 && fallen.length === 0) {
    return (
      <section className="fb-bands">
        <h2>Іменні загони</h2>
        <p className="fb-hint">
          Загін, що відзначиться в битві, дістане ім'я. Далі він росте, носить шрами, і втратити його можна лише раз.
        </p>
      </section>
    );
  }
  return (
    <section className="fb-bands">
      <div className="fb-army-head">
        <h2>Іменні загони</h2>
        <span>
          {bands.length} з {veterans.most}
        </span>
      </div>
      {bands.length > 0 && (
        <div className="fb-cards">
          {bands.map((b) => {
            const troop = known.troops[b.troop];
            const url = known.portraits[b.troop];
            const face = faceOfBand(b);
            return (
              <button key={b.id} type="button" className="fb-card fb-band" onClick={() => setOpen(b.id)}>
                {url && <img src={url} alt="" loading="lazy" />}
                <Scars of={face} />
                <Stripes rank={face.rank} />
                <span className="fb-band-plate">
                  <strong>{b.name}</strong>
                  {b.battleId ? (
                    <small>у битві</small>
                  ) : (
                    <small>
                      <span className="fb-bar">
                        <i style={{ width: `${Math.round((b.count / (troop?.count ?? b.count)) * 100)}%` }} />
                      </span>
                      <span title={troop?.name}>
                        {b.count}/{troop?.count ?? b.count}
                      </span>
                    </small>
                  )}
                </span>
              </button>
            );
          })}
          {bands.length < veterans.most && (
            <a className="ui-slot empty fb-band-new" href="#/battles">
              <b>+</b>
              Новий загін
            </a>
          )}
        </div>
      )}
      {fallen.length > 0 && (
        <p className="fb-fallen">
          <b>Полягли до останнього.</b>{" "}
          {fallen.map((f) => (
            <span key={f.id} title={storyOf(f)}>
              «{f.name}», {f.where}
            </span>
          ))}
        </p>
      )}
      {shown && (
        <BigCard
          id={shown.troop}
          band={shown}
          known={known}
          among={bands.map((b) => b.id)}
          onTurn={setOpen}
          onClose={() => setOpen(null)}
          {...(p.onBreakUp && !shown.battleId
            ? {
                busy: p.busy,
                onBreakUp: () => {
                  p.onBreakUp?.(shown.id);
                  setOpen(null);
                },
              }
            : {})}
        />
      )}
    </section>
  );
}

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
                <strong>{n.name}</strong>
                {told && <small>{told}</small>}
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
