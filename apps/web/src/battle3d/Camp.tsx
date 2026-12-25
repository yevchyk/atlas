import type { Army, BandView, FallenBand, LeaderView, PlayerNation } from "@atlas/shared";
import { type ReactNode, useMemo, useState } from "react";
import { Ring } from "../ui/Ring";
import { Sheet } from "../ui/Sheet";
import { clock } from "../ui/words";
import { BigCard } from "./BigCard";
import { faceOfBand, Scars, Stripes, storyOf } from "./band";
import { type Roster, veterans } from "./data";
import { Icon } from "./icons";
import { byTheFire, type Standing } from "./muster";
import { portraitOf } from "./portraits";
import { nations } from "./words";
import "./battle3d.css";
import "./camp.css";

/** The army at home: who leads it, squads with names by the fire, the rest in their rows. */
export function Camp(p: {
  known: Roster;
  nation: PlayerNation;
  /** The captain first. */
  leaders: readonly LeaderView[];
  /** Nameless fighters: those at home and those at battles. */
  army: Army;
  away: Army;
  bands: readonly BandView[];
  fallen: readonly FallenBand[];
  busy?: boolean | undefined;
  /** Where heroes are appointed and let go. */
  heroes?: ReactNode;
  /** A fighter's card, among those it lies with. */
  onOpen: (troop: string, among: readonly string[]) => void;
  onBreakUp?: ((id: string) => void) | undefined;
  /** The way to another nation, while it is open. */
  onOther?: (() => void) | undefined;
}) {
  const { known, bands, fallen } = p;
  const [open, setOpen] = useState<string | null>(null);
  const [leading, setLeading] = useState(false);
  const standing = useMemo(() => byTheFire(bands, p.army, known), [bands, p.army, known]);
  const shown = bands.find((b) => b.id === open);
  const [captain, ...others] = p.leaders;
  const rows = [
    ...Object.entries(p.army).map(([id, n]) => ({ id, n, fights: false })),
    ...Object.entries(p.away).map(([id, n]) => ({ id, n, fights: true })),
  ].filter(({ id, n }) => n > 0 && known.troops[id]);
  const among = rows.map((r) => r.id).filter((id, i, all) => all.indexOf(id) === i);
  return (
    <div className="cp">
      {captain && <Captain of={captain} others={others} {...(p.heroes ? { onHeroes: () => setLeading(true) } : {})} />}
      {standing.length > 0 && (
        <section className="cp-fire">
          <h2 className="cp-line">
            <span>
              Іменні загони{" "}
              <b>
                {bands.length}/{veterans.most}
              </b>
            </span>
          </h2>
          <ul>
            {standing.map((s) => (
              <li key={s.key}>
                <Squad of={s} known={known} onOpen={() => (s.band ? setOpen(s.key) : p.onOpen(s.troop, among))} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {rows.length > 0 ? (
        <section>
          <h2 className="cp-line">
            <span>Казарма</span>
          </h2>
          <ul className="cp-rows">
            {rows.map((r) => (
              <li key={`${r.id}-${r.fights}`}>
                <Fighter id={r.id} known={known} n={r.n} fights={r.fights} onOpen={(id) => p.onOpen(id, among)} />
              </li>
            ))}
          </ul>
        </section>
      ) : (
        bands.length === 0 && <p className="cp-none">Тут ще тихо. Бійці приходять із будівель і стають до табору.</p>
      )}
      {fallen.length > 0 && (
        <p className="cp-note">
          <b>Полягли до останнього.</b>{" "}
          {fallen.map((f) => (
            <span key={f.id} title={storyOf(f)}>
              «{f.name}», {f.where}
            </span>
          ))}
        </p>
      )}
      {p.onOther && (
        <p className="cp-note">
          Твоя фракція: <b>{nations[p.nation]}</b>. Доки нічого не збудовано, можна{" "}
          <button type="button" disabled={p.busy} onClick={p.onOther}>
            обрати іншу
          </button>
          .
        </p>
      )}
      {leading && (
        <Sheet title="Хто веде" onClose={() => setLeading(false)}>
          {p.heroes}
        </Sheet>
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
    </div>
  );
}

/** The captain at the tent, with the faces of the heroes who lead too. */
function Captain(p: { of: LeaderView; others: readonly LeaderView[]; onHeroes?: () => void }) {
  const { of: l, others } = p;
  const url = portraitOf(l.model);
  return (
    <section className="cp-captain">
      <span className="cp-face">{url && <img src={url} alt="" />}</span>
      <div>
        <p>
          <Icon name={l.battleId ? "swords" : l.outUntil ? "bandage" : "star"} size={15} />
          {l.battleId
            ? `Рівень ${l.level}, веде битву`
            : l.outUntil
              ? `Оговтається о ${clock(l.outUntil)}`
              : `Капітан, рівень ${l.level}`}
        </p>
        <h2>{l.name}</h2>
        {p.onHeroes && (
          <button type="button" className="cp-heroes" onClick={p.onHeroes}>
            <span className="fb-quiet">Герої</span>
            {others.map((h) => (
              <Ring key={h.id} url={portraitOf(h.model)} side="own" />
            ))}
          </button>
        )}
      </div>
    </section>
  );
}

function Squad({ of: s, known, onOpen }: { of: Standing; known: Roster; onOpen: () => void }) {
  const url = known.portraits[s.troop];
  const face = s.band && faceOfBand(s.band);
  return (
    <button type="button" className={`cp-squad ${s.band?.battleId ? "away" : ""}`} onClick={onOpen}>
      <span className="cp-art">
        {url && <img src={url} alt="" draggable={false} />}
        {face && <Scars of={face} />}
      </span>
      {face && <Stripes rank={face.rank} />}
      <b>{s.name}</b>
      <small>{s.deed}</small>
      <span className="cp-count">
        <span className="fb-bar">
          <i style={{ width: `${Math.min(100, (100 * s.count) / Math.max(1, s.most))}%` }} />
        </span>
        {s.count}/{s.most}
      </span>
      <small className="cp-now">
        <Icon name={s.now.sign} size={15} />
        {s.now.text}
      </small>
    </button>
  );
}

/** A small portrait of nameless fighters with their number. */
export function Fighter(p: {
  id: string;
  known: Roster;
  n: number;
  /** They are at a battle now. */
  fights?: boolean;
  onOpen: (id: string) => void;
}) {
  const troop = p.known.troops[p.id];
  const url = p.known.portraits[p.id];
  if (!troop) return null;
  return (
    <button
      type="button"
      className={`cp-one ${p.fights ? "away" : ""}`}
      title={troop.name}
      aria-label={`${troop.name}, ${p.n}${p.fights ? ", у битві" : ""}`}
      onClick={() => p.onOpen(p.id)}
    >
      {url && <img src={url} alt="" loading="lazy" draggable={false} />}
      {p.fights && <Icon name="swords" size={16} />}
      <b>{p.n}</b>
    </button>
  );
}
