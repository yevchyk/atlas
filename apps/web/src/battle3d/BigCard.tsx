import type { TroopTraitId } from "@atlas/shared";
import { useEffect, useRef, useState } from "react";
import type { Roster } from "./data";
import { Icon } from "./icons";
import { LivingPicture } from "./living/LivingPicture";
import { largePortraitOf } from "./portraits";
import { classes, traits } from "./words";

interface BigCardProps {
  id: string;
  known: Roster;
  /** The cards it lies among: a swipe or an arrow goes to the next one. */
  among?: readonly string[];
  onTurn?: (id: string) => void;
  onClose: () => void;
}

/** A finger must go this far, pixels, to turn a card over. */
const SWIPE = 48;

/** A fighter's card in full: the living painting, what the squad can do and what is said about it. */
export function BigCard({ id, known, among = [], onTurn, onClose }: BigCardProps) {
  const box = useRef<HTMLDialogElement>(null);
  const from = useRef<number | null>(null);
  const troop = known.troops[id];
  const at = among.indexOf(id);
  const turn = (by: number) => {
    const next = among[(at + by + among.length) % among.length];
    if (at >= 0 && next && next !== id) onTurn?.(next);
  };

  useEffect(() => {
    box.current?.showModal();
  }, []);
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

  return (
    <dialog
      ref={box}
      className="fb-big"
      aria-label={troop.name}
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
      <article className="fb-big-card" data-class={troop.class}>
        {url && <LivingPicture key={id} id={id} url={url} still={!come} />}
        <span className="fb-big-class">
          <Icon name={troop.class} size={18} />
          {classes[troop.class]}
        </span>
        <div className="fb-big-text">
          <h2>{troop.name}</h2>
          <dl>
            {(
              [
                ["бійців", troop.count],
                ["життя", troop.hp],
                ["удар", troop.power],
                ["захист", troop.defense],
                ["хід", troop.speed],
              ] as const
            ).map(([name, value]) => (
              <div key={name}>
                <dd>{value}</dd>
                <dt>{name}</dt>
              </div>
            ))}
          </dl>
          {troop.traits.length > 0 && <Traits key={id} list={troop.traits} />}
          <p className="fb-big-lore">{troop.lore}</p>
        </div>
      </article>
      <footer>
        {among.length > 1 && (
          <button type="button" aria-label="Попередня картка" onClick={() => turn(-1)}>
            <Icon name="back" size={22} />
          </button>
        )}
        <button type="button" className="fb-big-close" onClick={() => box.current?.close()}>
          Закрити
        </button>
        {among.length > 1 && (
          <button type="button" aria-label="Наступна картка" className="next" onClick={() => turn(1)}>
            <Icon name="back" size={22} />
          </button>
        )}
      </footer>
    </dialog>
  );
}

/** What the squad can do: names in a row, one of them explained, so that the painting stays in sight. */
function Traits({ list }: { list: readonly TroopTraitId[] }) {
  const [told, setTold] = useState(list[0] as TroopTraitId);
  return (
    <div className="fb-big-traits">
      {list.map((t) => (
        <button key={t} type="button" aria-pressed={t === told} onClick={() => setTold(t)}>
          {traits[t].name}
        </button>
      ))}
      <p aria-live="polite">{traits[told].about}</p>
    </div>
  );
}
