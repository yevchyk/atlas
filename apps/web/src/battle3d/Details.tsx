import {
  type FieldResult,
  type FieldSide,
  type FieldView,
  fightersOf,
  type LeaderGrowth,
  type Squad,
} from "@atlas/battle/field";
import type { ResourceId } from "@atlas/shared";
import type { ReactNode } from "react";
import { Price } from "../ui/Resource";
import { Ring } from "../ui/Ring";
import { Sheet } from "../ui/Sheet";
import { BandNewsList } from "./BandNews";
import { dwellings, firstPay, type Roster, rules } from "./data";
import { Icon } from "./icons";
import { time } from "./time";
import { fortDid, whyWon } from "./why";
import "./result.css";

/** The whole count of a battle for those who want to know: every squad, the walls, what was won and lost. */
export function Details(p: {
  view: FieldView;
  side: FieldSide;
  roster: Roster;
  tickSeconds: number;
  spoils: FieldResult | null;
  onClose: () => void;
}) {
  const { view, side, roster, tickSeconds, spoils } = p;
  const list = view.squads.filter((s) => s.side === side).sort((a, b) => b.kills - a.kills);
  const most = Math.max(1, ...list.map((s) => s.kills));
  return (
    <Sheet title="Як це було" onClose={p.onClose}>
      <p>
        {view.winner === side && whyWon(view, side, rules)} Бій тривав {time(view.tick * tickSeconds)}.
      </p>
      <section className="fb-count">
        <ul>
          {list.map((s) => (
            <Line key={s.id} squad={s} roster={roster} most={most} />
          ))}
        </ul>
      </section>
      {spoils && <Spoils spoils={spoils} roster={roster} prize />}
      {spoils && <Spoils spoils={spoils} roster={roster} />}
      <Fort did={fortDid(view, side, tickSeconds)} />
      {spoils?.bands && <BandNewsList news={spoils.bands} known={roster} />}
    </Sheet>
  );
}

/** What the own walls were worth: the next plan is drawn by this. */
function Fort({ did }: { did: ReturnType<typeof fortDid> }) {
  if (did.length === 0) return null;
  return (
    <section>
      <dl className="fb-spoils">
        {did.map(([name, what]) => (
          <div key={name} className={what ? undefined : "idle"}>
            <dt>{name}</dt>
            <dd>{what ?? "без діла"}</dd>
          </div>
        ))}
      </dl>
    </section>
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
      <Ring url={url} side="own" />
      <small>{s.hero?.name ?? s.name}</small>
      <span className="fb-bar">
        <i style={{ width: `${(100 * left) / Math.max(1, all)}%` }} />
      </span>
      <span title={s.status === "gone" ? "втекли з поля" : left === 0 ? "полягли" : `вціліло ${left} з ${all}`}>
        {left}/{all}
        <em className={s.kills === most ? "best" : ""} title={`убили ${s.kills}`}>
          <Icon name="skull" size={14} />
          {s.kills}
        </em>
      </span>
    </li>
  );
}

const growth = ({ level, learned }: LeaderGrowth) =>
  learned ? `${level}, вивчено «${rules.spells[learned]?.name}»` : `${level}, дар і снага зросли`;

/** What the battle has brought (`prize`), on a plate of its own, or what it has cost and taught. */
function Spoils({ spoils, roster, prize = false }: { spoils: FieldResult; roster: Roster; prize?: boolean }) {
  const army = (list: Record<string, number>, counted = true) => {
    const some = Object.entries(list).filter(([, n]) => n > 0);
    return some.length === 0 ? null : (
      <span className="fb-faces">
        {some.map(([id, n]) => (
          <span key={id} title={roster.troops[id]?.name ?? id}>
            {roster.portraits[id] && <img src={roster.portraits[id]} alt={roster.troops[id]?.name ?? id} />}
            {counted && n}
          </span>
        ))}
      </span>
    );
  };
  const price = (of: FieldResult["loot"]) => (Object.values(of).some((n) => n > 0) ? <Price of={of} /> : null);
  // The loot was promised at the door; what new beasts add is told apart, or the sums would not meet.
  const bonus: FieldResult["loot"] = firstPay(spoils.firsts?.length ?? 0);
  const loot: FieldResult["loot"] = Object.fromEntries(
    Object.entries(spoils.loot).map(([id, n]) => [
      id,
      (n ?? 0) - (bonus[id as ResourceId] ?? 0) - (spoils.bold?.[id as ResourceId] ?? 0),
    ]),
  );
  const brought: Array<[string, ReactNode]> = [
    ["Здобич", price(loot)],
    ["За сміливість", spoils.bold && price(spoils.bold)],
    ["Пристали до тебе", army(spoils.joined)],
    [
      "Уперше здолано",
      spoils.firsts && (
        <>
          {army(Object.fromEntries(spoils.firsts.map((id) => [id, 1])), false)} {price(bonus)}
        </>
      ),
    ],
    [
      spoils.golden ? "Золота картка" : "Відкрито будівлю",
      spoils.card && (dwellings.find((d) => d.id === spoils.card)?.name ?? spoils.card),
    ],
    ["Новий рівень", spoils.leader?.grown && growth(spoils.leader.grown)],
  ];
  const cost: Array<[string, ReactNode]> = [
    ["Винесли з замку", price(spoils.taken ?? {})],
    ["Зламано укріплень", spoils.broken || null],
    ["Не повернуться", army(spoils.lost)],
    [
      spoils.leader?.name ?? "",
      spoils.leader && `+${spoils.leader.xp} досвіду${spoils.leader.out ? ", лікує рани 6 годин" : ""}`,
    ],
  ];
  const rows = (prize ? brought : cost).filter(([, what]) => what);
  if (rows.length === 0) return null;
  const list = (
    <dl className="fb-spoils">
      {rows.map(([name, what]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{what}</dd>
        </div>
      ))}
    </dl>
  );
  return <section>{list}</section>;
}
