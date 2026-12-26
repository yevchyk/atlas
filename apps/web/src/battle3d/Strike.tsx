import { type FieldOrder, type FieldView, formatOf, inLine, type Squad, zealOf, zealReady } from "@atlas/battle/field";
import { useRef } from "react";
import { many } from "../ui/words";
import type { Roster } from "./data";
import { zealSkill } from "./learned";
import { span } from "./time";
import "./strike.css";

/**
 * Whether the orders in stock are worth a word: in a quick battle they come back faster than anybody gives them, so
 * the stock and the prices are shown only when few are left.
 */
export const scarce = (own: { points: number; cap: number }, tickSeconds: number): boolean =>
  tickSeconds > 10 || own.points * 2 < own.cap;

/** What an order costs: the stone of the stock with a number beside it. */
export function Cost({ of }: { of: number }) {
  return (
    <em>
      <i />
      {of}
    </em>
  );
}

const far = (a: Squad, b: Squad) => Math.hypot(a.x - b.x, a.y - b.y);

/** Whom a squad has in front of it: its fight, whom it was sent at, whom it shoots at, or the closest enemy. */
export function foeOf(s: Squad, view: FieldView): Squad | null {
  const of = (id: string | null) => view.squads.find((x) => x.id === id && inLine(x)) ?? null;
  return (
    of(s.fighting) ??
    of(s.order.kind === "attack" ? s.order.target : null) ??
    of(s.shooting) ??
    view.squads.filter((x) => x.side !== s.side && inLine(x)).sort((a, b) => far(s, a) - far(s, b))[0] ??
    null
  );
}

/** Somebody else must be this much closer before the key speaks of them instead of the one it has named. */
const CLOSER = 1.5;

/**
 * Whom the main order names. While nobody fights yet, two enemies who are almost as near would take turns on the
 * key, and a finger on its way to it would send the squad at the wrong one: the first one named stays.
 */
function useFoe(s: Squad | null, view: FieldView): Squad | null {
  const named = useRef<{ squad: string; foe: string } | null>(null);
  const next = s && foeOf(s, view);
  if (!s || !next) return null;
  const busy = s.fighting === next.id || s.shooting === next.id || s.order.kind === "attack";
  const old = named.current?.squad === s.id ? view.squads.find((x) => x.id === named.current?.foe && inLine(x)) : null;
  const foe = !busy && old && far(s, old) < far(s, next) * CLOSER ? old : next;
  named.current = { squad: s.id, foe: foe.id };
  return foe;
}

/**
 * The main order: one touch sends the squads at whoever is in front of them. Said to those who are at it already,
 * the same word lights their zeal: they strike harder for a while, then get their breath back.
 */
export function Strike(p: {
  squads: readonly Squad[];
  view: FieldView;
  roster: Roster;
  /** A lesson is about it. */
  guide?: boolean;
  /** Four quiet orders beside it leave little room. */
  tight?: boolean;
  onOrder: (order: FieldOrder) => boolean;
}) {
  const { squads, view, roster } = p;
  const { rules } = roster.context;
  const first = squads[0];
  const foe = useFoe(first && inLine(first) ? first : null, view);
  if (!first || !foe) return null;
  const { blows, rests } = zealOf(view, first);
  const engaged = squads.some((s) => s.fighting || s.shooting);
  const ready = squads.some((s) => zealReady(view, s));
  const { costs, zeal } = rules.command;
  if (blows > 0)
    return (
      <p className="fb-lit" role="status">
        <i className="fb-flame" />
        <b>Завзяті</b>
        <small>
          +{zeal.percent}%, ще {many(blows, ["удар", "удари", "ударів"])}
        </small>
      </p>
    );
  if (engaged && !ready) {
    // Without a leader in line nobody can light them.
    if (rests === 0) return null;
    return (
      <p className="fb-lit rests" role="status">
        <b>Відсапуються</b>
        <small>ще {span(rests * formatOf(rules, view.format).tickSeconds)}</small>
      </p>
    );
  }
  return (
    <button
      type="button"
      className={`fb-strike ${p.tight ? "tight" : ""} ${p.guide ? "guide" : ""}`}
      onClick={() => {
        if (p.onOrder({ type: "attack", squads: squads.map((s) => s.id), target: foe.id }) && ready) zealSkill.learn();
      }}
    >
      <span>
        <b>{engaged ? "Навались!" : "У бій!"}</b>
        <small>{ready && engaged && !zealSkill.known() ? `удар +${zeal.percent}%` : foe.name}</small>
      </span>
      <Cost of={squads.length > 1 ? costs.group : costs.attack} />
    </button>
  );
}
