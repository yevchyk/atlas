import type { BandView, Drill } from "@atlas/shared";
import { useEffect, useRef, useState } from "react";
import { useBack } from "../ui/back";
import { Letter } from "../ui/Letter";
import { bonusOf, drillText, faceOfBand, Scars, Stripes, storyOf, traitOf } from "./band";
import { type Roster, veterans } from "./data";
import { edgesOf } from "./edges";
import { Icon } from "./icons";
import { LivingPicture } from "./living/LivingPicture";
import { largePortraitOf } from "./portraits";
import { skillText } from "./skills";
import { alone, classes, traits } from "./words";

interface BigCardProps {
  id: string;
  known: Roster;
  /** A squad with a name: its own story instead of the troop's. Cards of such squads lie together by their ids. */
  band?: BandView;
  onBreakUp?: () => void;
  busy?: boolean | undefined;
  /** The cards it lies among: a swipe or an arrow goes to the next one. */
  among?: readonly string[];
  onTurn?: (id: string) => void;
  onClose: () => void;
}

/** A finger must go this far, pixels, to turn a card over. */
const SWIPE = 48;

/** A fighter's card in full: the living painting, what the squad can do and what is said about it. */
export function BigCard({ id, known, band, among = [], onTurn, onClose, onBreakUp, busy }: BigCardProps) {
  const box = useRef<HTMLDialogElement>(null);
  useBack(() => box.current?.close());
  const from = useRef<number | null>(null);
  const troop = known.troops[id];
  const mark = band?.id ?? id;
  const at = among.indexOf(mark);
  const turn = (by: number) => {
    const next = among[(at + by + among.length) % among.length];
    if (at >= 0 && next && next !== mark) onTurn?.(next);
  };

  useEffect(() => {
    box.current?.showModal();
  }, []);
  const [letter, setLetter] = useState(false);
  /** The large painting comes a moment later; until then the small one holds its place. */
  const [large, setLarge] = useState<{ id: string; url: string | null } | null>(null);
  useEffect(() => {
    let gone = false;
    largePortraitOf(id)
      .catch(() => null)
      .then((url) => !gone && setLarge({ id, url }));
    return () => {
      gone = true;
    };
  }, [id]);
  if (!troop) return null;
  const come = large?.id === id;
  const url = (come && large.url) || known.portraits[id];
  const bonus: Drill = band ? bonusOf(band) : {};
  const face = band && faceOfBand(band);
  const { rules } = known.context;
  const skill = troop.skill === undefined ? undefined : rules.skills[troop.skill];
  const edges = edgesOf(troop);
  const abilities: Ability[] = [
    // First what they do when they are told to, then what they always are.
    ...(skill ? [{ id: "skill", name: skill.name, about: skillText(skill, rules), asked: true }] : []),
    ...(band?.traits ?? []).flatMap((t) => {
      const found = traitOf(t);
      return found ? [{ id: t, name: found.name, about: `${found.about} ${sentence(drillText(found.gives))}` }] : [];
    }),
    ...troop.traits.map((t) => ({ id: t, ...traits[t] })),
    ...(troop.lone ? [{ id: "lone", ...alone }] : []),
  ];

  const card = (
    <dialog
      ref={box}
      className="fb-big"
      aria-label={band?.name ?? troop.name}
      onClose={onClose}
      onClick={(e) => e.target === box.current && box.current?.close()}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") turn(1);
        if (e.key === "ArrowLeft") turn(-1);
      }}
      onPointerDown={(e) => {
        from.current = e.clientX;
      }}
      onPointerUp={(e) => {
        const went = from.current === null ? 0 : e.clientX - from.current;
        from.current = null;
        if (Math.abs(went) > SWIPE) turn(went < 0 ? 1 : -1);
      }}
    >
      <article className="fb-big-card" data-rank={1 + (face?.rank ?? (troop.class === "monster" ? 1 : 0))}>
        <div className="fb-big-art">
          {url && <LivingPicture key={id} id={id} url={url} still={!come} />}
          {face && <Scars of={face} />}
          {face && <Stripes rank={face.rank} />}
          <span className="ui-plate fb-big-class">
            <Icon name={troop.class} size={18} />
            {classes[troop.class]}
          </span>
          <button type="button" className="fb-round" aria-label="Закрити" onClick={() => box.current?.close()}>
            <Icon name="close" size={18} />
          </button>
          {band && (
            <button
              type="button"
              className="fb-round send"
              aria-label="Листівка для друзів"
              onClick={() => setLetter(true)}
            >
              <Icon name="letter" size={24} />
            </button>
          )}
          {among.length > 1 && (
            <>
              <button type="button" className="fb-round past" aria-label="Попередня картка" onClick={() => turn(-1)}>
                <Icon name="back" />
              </button>
              <button type="button" className="fb-round next" aria-label="Наступна картка" onClick={() => turn(1)}>
                <Icon name="back" />
              </button>
            </>
          )}
        </div>
        <div className="ui-panel fb-big-text">
          <h2>{band?.name ?? troop.name}</h2>
          {band && face && (
            <p className="fb-big-band">
              {troop.name}, {veterans.ranks[face.rank]?.name.toLowerCase()}
            </p>
          )}
          <div className="fb-big-count">
            <span className="fb-bar">
              <i style={{ width: `${Math.min(100, (100 * (band?.count ?? troop.count)) / troop.count)}%` }} />
            </span>
            <b>{band ? `${band.count}/${troop.count}` : troop.count}</b>
          </div>
          <dl>
            {(
              [
                ["life", "життя", troop.hp, ""],
                ["power", "удар", troop.power, bonus.power ? `+${bonus.power}%` : ""],
                ["defense", "захист", troop.defense, bonus.defense ? `+${bonus.defense}` : ""],
                ["speed", "хід", troop.speed, bonus.speed ? `+${bonus.speed}` : ""],
              ] as const
            ).map(([sign, name, value, more]) => (
              <div key={name} className="ui-slot">
                <Icon name={sign} size={24} />
                <dd className={value >= 1000 ? "long" : undefined}>{value}</dd>
                <dt>
                  {name}
                  {more && <i> {more}</i>}
                </dt>
              </div>
            ))}
          </dl>
          <p className="fb-big-edges">
            {edges.good.length > 0 && (
              <span>
                <b>Сильні проти</b> {edges.good.join(", ")}
              </span>
            )}
            {edges.bad.length > 0 && (
              <span className="bad">
                <b>Бояться</b> {edges.bad.join(", ")}
              </span>
            )}
          </p>
          {abilities.length > 0 && <Traits key={`can-${mark}`} list={abilities} />}
          <p className="fb-big-lore">{band ? sentence(storyOf(band)) : (troop.tale ?? troop.lore)}</p>
          {onBreakUp && <BreakUp key={`end-${mark}`} busy={busy} onSure={onBreakUp} />}
        </div>
      </article>
    </dialog>
  );
  // The letter lies beside the card, not inside it: a swipe over the letter turns no cards.
  return (
    <>
      {card}
      {letter && band && face && url && (
        <Letter
          card={{
            art: url,
            title: band.name,
            lines: [`${troop.name}, ${veterans.ranks[face.rank]?.name.toLowerCase()}`, sentence(storyOf(band))],
          }}
          onClose={() => setLetter(false)}
        />
      )}
    </>
  );
}

interface Ability {
  id: string;
  name: string;
  about: string;
  /** Used when the player says so, not all the time. */
  asked?: boolean;
}
const sentence = (text: string) => (text ? `${text.replace(/^./, (c) => c.toUpperCase())}.` : "");

/** The name is lost for good, so it takes a second tap. */
function BreakUp({ busy, onSure }: { busy: boolean | undefined; onSure: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <button
      type="button"
      className={`fb-breakup ${sure ? "sure" : ""}`}
      disabled={busy}
      onClick={() => (sure ? onSure() : setSure(true))}
    >
      {sure ? "Точно? Бійці лишаться, ім'я зникне" : "Розпустити загін"}
    </button>
  );
}

/** What the squad can do: names in a row, one of them explained, so that the painting stays in sight. */
function Traits({ list }: { list: readonly Ability[] }) {
  const [told, setTold] = useState(list[0] as Ability);
  return (
    <div className="fb-big-traits">
      {list.map((t) => (
        <button
          key={t.id}
          type="button"
          className={t.asked ? "asked" : ""}
          aria-pressed={t.id === told.id}
          onClick={() => setTold(t)}
        >
          {t.name}
        </button>
      ))}
      <p aria-live="polite">{told.about}</p>
    </div>
  );
}
