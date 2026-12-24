import { type FieldResult, type FieldSide, type FieldView, fightersOf, type Squad } from "@atlas/battle/field";
import { type ReactNode, useEffect, useState } from "react";
import { Price } from "../ui/Resource";
import { BandNewsList } from "./Bands";
import { dwellings, type Roster } from "./data";
import { Icon } from "./icons";
import { LivingPicture } from "./living/LivingPicture";
import { largePortraitOf, portraitOf } from "./portraits";
import { time } from "./time";
import "./battle3d.css";
import "./result.css";

/** Whose face stands over the end of a battle: who decided it. A hero counts for more than the crowd. */
function faceOf(view: FieldView, side: FieldSide): string | null {
  const theirs = view.squads.filter((s) => s.side === side);
  const best = theirs.find((s) => s.hero) ?? [...theirs].sort((a, b) => b.kills - a.kills)[0];
  return best ? (best.hero?.model ?? best.troop) : null;
}

/** The painting of a fighter from edge to edge: small at once, large and alive when it has come. */
export function Painting({ id }: { id: string }) {
  const [large, setLarge] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    void largePortraitOf(id).then((url) => !gone && setLarge(url));
    return () => {
      gone = true;
    };
  }, [id]);
  const url = large ?? portraitOf(id);
  return url && <LivingPicture id={id} url={url} still={large === null} />;
}

export function Result(p: {
  view: FieldView;
  side: FieldSide;
  roster: Roster;
  tickSeconds: number;
  spoils: FieldResult | null;
  onAgain?: (() => void) | undefined;
  /** What the way out is called. */
  next?: string | undefined;
  onLeave: () => void;
}) {
  const { view, side, roster, tickSeconds, spoils } = p;
  const won = view.winner === side;
  const draw = view.winner === "draw";
  const face = faceOf(view, won || draw ? side : side === "attacker" ? "defender" : "attacker");
  const list = view.squads.filter((s) => s.side === side).sort((a, b) => b.kills - a.kills);
  const most = Math.max(1, ...list.map((s) => s.kills));
  return (
    <div className={`fb-result ${won ? "won" : draw ? "" : "lost"}`}>
      <div className="fb-result-art">{face && portraitOf(face) && <Painting id={face} />}</div>
      <div className="fb-result-page">
        <h2>{draw ? "Нічия" : won ? "Перемога" : "Поразка"}</h2>
        <p>
          {won ? "Поле твоє." : draw ? "Обидва війська розійшлися." : "Військо відступило."} Бій тривав{" "}
          {time(view.tick * tickSeconds)}.
        </p>
        {spoils?.bands && <BandNewsList news={spoils.bands} known={roster} />}
        {spoils && <Spoils spoils={spoils} roster={roster} />}
        <ul className="ui-panel">
          {list.map((s) => (
            <Line key={s.id} squad={s} roster={roster} most={most} />
          ))}
        </ul>
      </div>
      <div className="fb-result-buttons">
        <button type="button" className={p.onAgain ? "fb-quiet" : "fb-main"} onClick={p.onLeave}>
          {p.next ?? (p.onAgain ? "Вийти" : "До битв")}
        </button>
        {p.onAgain && (
          <button type="button" className="fb-main" onClick={p.onAgain}>
            Ще раз
          </button>
        )}
      </div>
    </div>
  );
}

/** A squad after the battle: who is left of it, and how many it has felled. */
function Line({ squad: s, roster, most }: { squad: Squad; roster: Roster; most: number }) {
  const troop = roster.troops[s.troop];
  if (!troop) return null;
  const all = Math.round(s.maxHp / (troop.hp * 100));
  const left = s.status === "dead" ? 0 : fightersOf(s, troop);
  const url = roster.portraits[s.hero?.model ?? s.troop] ?? roster.portraits[s.troop];
  return (
    <li className={left === 0 ? "dead" : ""}>
      {url ? <img src={url} alt="" /> : <span />}
      <span>
        <b className={s.band ? "named" : ""}>{s.hero?.name ?? s.name}</b>
        <small>
          {s.hero && s.band && `${s.band.name}, `}
          {s.status === "gone" ? "втекли з поля" : left === 0 ? "полягли" : `вціліло ${left} з ${all}`}
        </small>
        <span className="fb-bar">
          <i style={{ width: `${(100 * left) / Math.max(1, all)}%` }} />
        </span>
      </span>
      <em className={s.kills === most ? "best" : ""} title={`убили ${s.kills}`}>
        {s.kills}
        <Icon name="skull" size={16} />
      </em>
    </li>
  );
}

/** What the battle has cost and brought. */
function Spoils({ spoils, roster }: { spoils: FieldResult; roster: Roster }) {
  const army = (list: Record<string, number>) => {
    const some = Object.entries(list).filter(([, n]) => n > 0);
    return some.length === 0 ? null : (
      <span className="fb-faces">
        {some.map(([id, n]) => (
          <span key={id} title={roster.troops[id]?.name ?? id}>
            {roster.portraits[id] && <img src={roster.portraits[id]} alt={roster.troops[id]?.name ?? id} />}
            {n}
          </span>
        ))}
      </span>
    );
  };
  const price = (of: FieldResult["loot"]) => (Object.values(of).some((n) => n > 0) ? <Price of={of} /> : null);
  const rows = (
    [
      ["Здобич", price(spoils.loot)],
      ["Пристали до тебе", army(spoils.joined)],
      ["Відкрито будівлю", spoils.card && (dwellings.find((d) => d.id === spoils.card)?.name ?? spoils.card)],
      ["Винесли з замку", price(spoils.taken ?? {})],
      ["Зламано укріплень", spoils.broken || null],
      ["Не повернуться", army(spoils.lost)],
      [
        spoils.leader?.name ?? "",
        spoils.leader && `+${spoils.leader.xp} досвіду${spoils.leader.out ? ", лікує рани 6 годин" : ""}`,
      ],
    ] satisfies Array<[string, ReactNode]>
  ).filter(([, what]) => what);
  if (rows.length === 0) return null;
  return (
    <dl className="ui-panel fb-spoils">
      {rows.map(([name, what]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{what}</dd>
        </div>
      ))}
    </dl>
  );
}
