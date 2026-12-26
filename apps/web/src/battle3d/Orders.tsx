import { type FieldOrder, type FieldView, formatOf, type Squad, type Stance, spellCost } from "@atlas/battle/field";
import { type SpellId, shootsAfar, type Troop } from "@atlas/shared";
import type { Roster } from "./data";
import { Icon } from "./icons";
import { Cost, Strike } from "./Strike";
import { SkillKey } from "./skills";
import { span } from "./time";

/**
 * The row of the board: on the left what is a matter of taste (spells of a hero, or how to stand), on the right the
 * one big order. While a spell is in the hand the big place says what it does.
 */
export function Orders(p: {
  squads: Squad[];
  view: FieldView;
  roster: Roster;
  group: boolean;
  aim: SpellId | null;
  /** A hero's squad shows how it stands instead of the spells. */
  tactics: boolean;
  /** What a lesson is about: a spell or the main order. */
  guide: SpellId | "strike" | null;
  /** The first battle of all: one big order, how to stand comes later. */
  plain?: boolean;
  onGroup: () => void;
  onAim: (spell: SpellId) => void;
  onOrder: (order: FieldOrder) => boolean;
}) {
  const { squads, view, roster, group, aim, guide } = p;
  const { rules, troops } = roster.context;
  const first = squads[0] as Squad;
  const ids = squads.map((s) => s.id);
  const own = view.sides[first.side];
  const hero = squads.length === 1 && !p.tactics ? first.hero : null;
  const spells = hero ? (hero.spells ?? (Object.keys(rules.spells) as SpellId[])) : [];
  const spell = aim ? rules.spells[aim] : undefined;
  if (squads.every((s) => s.status === "fleeing"))
    return (
      <div className="fb-acts">
        <button type="button" className="fb-strike" onClick={() => p.onOrder({ type: "rally", squads: ids })}>
          <span>
            <b>Зібрати!</b>
            <small>поки герой поруч</small>
          </span>
          <Cost of={rules.command.costs.rally} />
        </button>
      </div>
    );

  const all = (stance: Stance) => squads.every((s) => s.stance === stance);
  /** The same touch puts a stance on and takes it off. */
  const stand = (stance: Stance) => p.onOrder({ type: "stance", squads: ids, stance: all(stance) ? "attack" : stance });
  const moving = squads.some((s) => s.moving);
  // Nobody shoots on the move: there is nothing to forbid, and the place is taken by "stop".
  const shoots = (squads.length > 1 || !moving) && squads.some((s) => shootsAfar(troops[s.troop] as Troop));
  return (
    <div className="fb-acts">
      {spells.map((id) => {
        const mana = spellCost(view, first.side, id, rules);
        const name = rules.spells[id]?.name ?? id;
        return (
          <button
            key={id}
            type="button"
            className={`fb-spell ${aim === id ? "on" : ""} ${guide === id ? "guide" : ""}`}
            disabled={own.mana < mana}
            onClick={() => p.onAim(id)}
            aria-label={`${name}, ${mana} снаги`}
            title={name}
          >
            <Icon name={id} size={26} />
            <em>
              <i />
              {mana}
            </em>
          </button>
        );
      })}
      {!hero && !p.plain && (
        <>
          {/* Those who stand need no word to stand: the place is for what else they can do. */}
          {(squads.length > 1 || moving) && (
            <Slot icon="spears" name="Стій" onTap={() => p.onOrder({ type: "hold", squads: ids })} />
          )}
          <Slot icon="hold" name="Оборона" on={all("defend")} onTap={() => stand("defend")} />
          {shoots && <Slot icon="quiet" name="Тихо" on={all("hold-fire")} onTap={() => stand("hold-fire")} />}
          <Slot icon="group" name="Разом" on={group} onTap={p.onGroup} />
        </>
      )}
      {!spell && !p.plain && squads.length === 1 && (
        <SkillKey squad={first} view={view} roster={roster} onOrder={p.onOrder} />
      )}
      {spell ? (
        <p className="fb-tells" role="status">
          {spell.about.replace("{t}", span(spell.ticks * formatOf(rules, view.format).tickSeconds))}
        </p>
      ) : (
        <Strike
          squads={squads}
          view={view}
          roster={roster}
          guide={guide === "strike"}
          tight={!hero && !p.plain && shoots}
          onOrder={p.onOrder}
        />
      )}
    </div>
  );
}

/** A quiet order: a sign in a nest with its name under it. */
function Slot(p: { icon: string; name: string; on?: boolean; off?: boolean; onTap: () => void }) {
  return (
    <button
      type="button"
      className={`fb-spell fb-stand ${p.on ? "on" : ""}`}
      disabled={p.off}
      onClick={p.onTap}
      aria-pressed={p.on}
    >
      <Icon name={p.icon} size={20} />
      <small>{p.name}</small>
    </button>
  );
}
