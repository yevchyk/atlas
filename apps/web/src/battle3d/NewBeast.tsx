import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { signOf } from "../ui/art";
import { useBack } from "../ui/back";
import { Ring } from "../ui/Ring";
import { firstPay, type Roster } from "./data";
import { LivingPicture } from "./living/LivingPicture";
import { largePortraitOf } from "./portraits";
import "./battle3d.css";
import "./beast.css";

const key = "atlas.met";
const met = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]") as string[];
  } catch {
    return [];
  }
};
const remember = (id: string) => {
  try {
    localStorage.setItem(key, JSON.stringify([...new Set([...met(), id])]));
  } catch {
    // A private window: the page of the journal may open once more.
  }
};

/** Beasts beaten for the first time whose page this device has not shown yet. An old battle opened again stays quiet. */
export const unmet = (firsts: readonly string[] | undefined): string[] => {
  const told = met();
  return (firsts ?? []).filter((id) => !told.includes(id));
};

/** Makes a pen drawing out of a painting: what differs from its own blurred copy stays as lines, the rest is paper. */
const Ink = () => (
  <svg width="0" height="0" role="presentation">
    <filter id="met-ink" colorInterpolationFilters="sRGB">
      <feColorMatrix type="saturate" values="0" result="grey" />
      <feColorMatrix type="matrix" values="-1 0 0 0 1  0 -1 0 0 1  0 0 -1 0 1  0 0 0 1 0" />
      <feGaussianBlur stdDeviation="2.4" result="veil" />
      <feBlend in="veil" in2="grey" mode="color-dodge" />
      <feComponentTransfer>
        <feFuncR type="gamma" exponent="2.6" amplitude="0.86" offset="0.14" />
        <feFuncG type="gamma" exponent="2.8" amplitude="0.9" offset="0.1" />
        <feFuncB type="gamma" exponent="3" amplitude="0.93" offset="0.07" />
      </feComponentTransfer>
    </filter>
  </svg>
);

/** A new kind of beast is beaten: its page in the hunter's journal, before anything is counted. */
export function NewBeast({ id, known, onClose }: { id: string; known: Roster; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [large, setLarge] = useState<string | null>(null);
  useBack(() => box.current?.close());
  useEffect(() => {
    if (!box.current?.open) box.current?.showModal();
    let gone = false;
    largePortraitOf(id)
      .then((url) => !gone && setLarge(url))
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [id]);
  const troop = known.troops[id];
  const small = known.portraits[id];
  const url = large ?? small;
  if (!troop || !url) return null;
  return createPortal(
    <dialog
      ref={box}
      className="fb met"
      aria-label={troop.name}
      onClose={() => {
        remember(id);
        onClose();
      }}
    >
      <div className="met-art">
        <LivingPicture id={id} url={url} still={!large} />
      </div>
      <article className="met-page">
        <div className="met-sketch" aria-hidden="true">
          <Ink />
          <img src={url} alt="" />
        </div>
        <small>Перша перемога</small>
        <h2>{troop.name}</h2>
        <p>{troop.lore}</p>
        <ul>
          <li>
            <img src={signOf("res-gold") ?? ""} alt="" />+{firstPay(1).gold ?? 0} золота
          </li>
          <li>
            <Ring url={small} side="own" />
            Можеш узяти це обличчя собі
          </li>
          <li>
            <img src={signOf("book") ?? ""} alt="" />
            Сторінку бестіарію відкрито
          </li>
        </ul>
        <button type="button" className="fb-main" onClick={() => box.current?.close()}>
          Далі
        </button>
      </article>
    </dialog>,
    document.body,
  );
}
