import { fightersOf, type Squad } from "@atlas/battle/field";
import { Scars, Stripes } from "./band";
import type { Roster } from "./data";
import { Icon } from "./icons";

/** A squad in the hand: its face, how many are left, their spirit, and what it waits for. */
export function SquadCard(p: {
  squad: Squad;
  roster: Roster;
  /** The gift of a hero nearby works for this squad. */
  gifted: boolean;
  /** The battle goes on, and the player leads it. */
  fight: boolean;
  /** Strong blows still in it, or a word would light it now. */
  zeal: "lit" | "ready" | null;
  chosen: boolean;
  guide: boolean;
  onTap: () => void;
  onHold: () => void;
}) {
  const { squad, roster } = p;
  const troop = roster.troops[squad.troop];
  const picture = roster.portraits[squad.hero?.model ?? squad.troop] ?? roster.portraits[squad.troop];
  const lost = squad.status === "dead" || squad.status === "gone";
  /** Stands with nothing to do: with many squads one is easily forgotten. */
  const idle =
    p.fight &&
    squad.status === "line" &&
    squad.order.kind === "none" &&
    !squad.moving &&
    !squad.fighting &&
    !squad.shooting &&
    !squad.breaking;
  const count = lost || !troop ? 0 : fightersOf(squad, troop);
  const mood = lost
    ? "lost"
    : squad.status === "fleeing"
      ? "fleeing"
      : squad.morale < 3000
        ? "shaken"
        : squad.fighting
          ? "fighting"
          : "calm";
  return (
    <button
      type="button"
      className={`fb-card ${p.chosen ? "chosen" : ""} ${p.guide ? "guide" : ""}`}
      data-mood={mood}
      data-zeal={lost ? undefined : (p.zeal ?? undefined)}
      disabled={lost}
      onClick={p.onTap}
      onDoubleClick={p.onHold}
      aria-label={`${squad.hero?.name ?? squad.name}: ${count}`}
    >
      {picture ? <img src={picture} alt="" draggable={false} /> : <span className="fb-card-blank">{squad.name}</span>}
      {squad.band && <Scars of={squad.band} />}
      {squad.band && <Stripes rank={squad.band.rank} />}
      <span className={`fb-card-class ${p.gifted && !lost ? "gifted" : ""}`}>
        <Icon name={troop?.class ?? "infantry"} size={14} />
      </span>
      {squad.hero && (
        <span className="fb-card-hero">
          <Icon name="star" size={12} />
        </span>
      )}
      {idle && (
        <span className="fb-card-idle" title="Чекає наказу">
          <Icon name="condition" size={15} />
        </span>
      )}
      {p.zeal && !lost && (
        <span className="fb-card-zeal" title={p.zeal === "lit" ? "Б'ються завзято" : "Чекають слова: навались!"}>
          <Icon name="zeal" size={20} />
        </span>
      )}
      <span className="fb-card-foot">
        <b>{lost ? "—" : count}</b>
        <span className="fb-card-bars">
          <i className="hp" style={{ width: `${(100 * squad.hp) / squad.maxHp}%` }} />
          <i className="morale" style={{ width: `${squad.morale / 100}%` }} />
        </span>
      </span>
    </button>
  );
}
