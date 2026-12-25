import { type FieldOrder, type FieldView, formatOf, inLine, type Squad, zealOf, zealReady } from "@atlas/battle/field";
import type { Roster } from "./data";
import { Icon } from "./icons";
import { zealSkill } from "./learned";
import { span } from "./time";
import "./strike.css";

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
  onOrder: (order: FieldOrder) => boolean;
}) {
  const { squads, view, roster } = p;
  const { rules } = roster.context;
  const first = squads[0];
  const foe = first && inLine(first) ? foeOf(first, view) : null;
  if (!first || !foe) return null;
  const { blows, rests } = zealOf(view, first);
  const engaged = squads.some((s) => s.fighting || s.shooting);
  const ready = squads.some((s) => zealReady(view, s));
  if (blows > 0)
    return (
      <p className="fb-strike lit" role="status">
        <Icon name="zeal" size={26} />
        <b>Завзяті</b>
        <span className="fb-blows" role="img" aria-label={`Сильних ударів: ${blows}`}>
          {Array.from({ length: rules.command.zeal.blows }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: sparks are a counter, their order is their identity
            <i key={i} className={i < blows ? "full" : ""} />
          ))}
        </span>
      </p>
    );
  if (engaged && !ready) {
    // Without a leader in line nobody can light them.
    if (rests === 0) return null;
    return (
      <p className="fb-strike rests" role="status">
        <b>Відсапуються</b>
        <small>{span(rests * formatOf(rules, view.format).tickSeconds)}</small>
      </p>
    );
  }
  const { costs, zeal } = rules.command;
  return (
    <button
      type="button"
      className={`fb-strike ${p.guide ? "guide" : ""}`}
      onClick={() => {
        if (p.onOrder({ type: "attack", squads: squads.map((s) => s.id), target: foe.id }) && ready) zealSkill.learn();
      }}
    >
      <Icon name={ready ? "zeal" : "attack"} size={26} />
      <span>
        <b>{engaged ? "Навались!" : "У бій!"}</b>
        <small>{ready && engaged && !zealSkill.known() ? `удар сильніший на ${zeal.percent}%` : foe.name}</small>
      </span>
      <em>{squads.length > 1 ? costs.group : costs.attack}</em>
    </button>
  );
}
