import { type FieldOrder, type FieldView, formatOf, type Squad, type Stance, spellCost } from "@atlas/battle/field";
import type { SpellId } from "@atlas/shared";
import { useState } from "react";
import type { Roster } from "./data";
import { Icon } from "./icons";
import { moreOrders, orderSkill } from "./learned";
import { Strike } from "./Strike";
import { span } from "./time";
import { doing, stances } from "./words";

const aimHints = {
  place: "Торкнись місця на полі",
  "own-squad": "Торкнись свого загону",
  hero: "Торкнись знаку ще раз, щоб гукнути",
};

interface OrdersProps {
  squads: Squad[];
  view: FieldView;
  roster: Roster;
  group: boolean;
  aim: SpellId | null;
  /** What a lesson is about: a spell or the main order. */
  guide: SpellId | "strike" | null;
  onGroup: () => void;
  onAim: (spell: SpellId) => void;
  onOrder: (order: FieldOrder) => boolean;
  onClose: () => void;
}

/** What can be said to the chosen squads. */
export function Orders({ squads, view, roster, group, aim, guide, ...on }: OrdersProps) {
  const { rules, troops } = roster.context;
  const first = squads[0] as Squad;
  const ids = squads.map((s) => s.id);
  const many = squads.length > 1;
  const { costs } = rules.command;
  const own = view.sides[first.side];
  const target = first.fighting ?? (first.order.kind === "attack" ? first.order.target : first.shooting);
  const foe = target ? (view.squads.find((s) => s.id === target)?.name ?? null) : null;
  const fleeing = squads.every((s) => s.status === "fleeing");
  const shoots = squads.some((s) => troops[s.troop]?.attack === "ranged" || troops[s.troop]?.attack === "magic-area");
  const spells = first.hero ? (first.hero.spells ?? (Object.keys(rules.spells) as SpellId[])) : [];
  const lasts = aim ? (rules.spells[aim]?.ticks ?? 0) * formatOf(rules, view.format).tickSeconds : 0;
  const hint = aim
    ? aimHints[rules.spells[aim]?.aim ?? "place"]
    : fleeing
      ? "Поклич назад, поки герой поруч"
      : orderSkill.known()
        ? null
        : squads.some((s) => s.fighting)
          ? "Торкнись поля, щоб вийти з бою (−2)"
          : "Торкнись поля: іти. Торкнись ворога: бити";
  // The common hint is for the first orders; later it only takes up the screen.
  const taught = own.spent > 4 && !aim && !fleeing;
  /** Touching the field and the enemy is enough for most battles; the rest opens for those who want it. */
  const [more, setMore] = useState(moreOrders.get);
  const open = more || group || many;
  const next: Stance[] = shoots ? ["attack", "defend", "hold-fire"] : ["attack", "defend"];
  return (
    <div className="fb-orders">
      {/* What comes and goes stands above the buttons: they never move from under a thumb. */}
      {!taught && hint && <small className="fb-hint">{hint}</small>}
      <button type="button" className="ui-plate fb-orders-head" onClick={on.onClose} aria-label="Зняти вибір">
        <b>{many ? `Разом: ${squads.length} загони` : (first.hero?.name ?? first.name)}</b>
        <small>{many ? squads.map((s) => s.name).join(", ") : doing(first, foe)}</small>
        <Icon name="close" size={12} />
      </button>
      {first.hero && !many && aim && (
        <p className="fb-tells" role="status">
          <b>{rules.spells[aim]?.name}.</b> {rules.spells[aim]?.about.replace("{t}", span(lasts))}
        </p>
      )}
      {first.hero && !many && (
        <div className="fb-spells">
          <span className="fb-mana">
            <span className="ui-unseen">Мана </span>
            {own.mana}
          </span>
          {spells.map((id) => {
            const mana = spellCost(view, first.side, id, rules);
            const name = rules.spells[id]?.name ?? id;
            return (
              <button
                key={id}
                type="button"
                className={`fb-spell ${aim === id ? "on" : ""} ${guide === id ? "guide" : ""}`}
                disabled={own.mana < mana}
                onClick={() => on.onAim(id)}
                aria-label={`${name}, ${mana} мани`}
                title={name}
              >
                <Icon name={id} size={32} />
                <em>{mana}</em>
              </button>
            );
          })}
        </div>
      )}
      {!aim && !fleeing && (
        <div className="fb-strikes">
          <Strike squads={squads} view={view} roster={roster} guide={guide === "strike"} onOrder={on.onOrder} />
          {!open && (
            <button
              type="button"
              className="fb-round"
              aria-label="Ще накази"
              onClick={() => setMore(moreOrders.turn(true))}
            >
              <Icon name="menu" />
            </button>
          )}
        </div>
      )}
      <div className="fb-buttons" hidden={!open && !fleeing}>
        {fleeing ? (
          <Order
            icon="rally"
            name="Зібрати"
            cost={costs.rally}
            onTap={() => on.onOrder({ type: "rally", squads: ids })}
          />
        ) : (
          <>
            {squads.some((s) => s.moving) && (
              <Order
                icon="hold"
                name="Стій"
                cost={many ? costs.group : costs.hold}
                onTap={() => on.onOrder({ type: "hold", squads: ids })}
              />
            )}
            {next.map((s) => (
              <Order
                key={s}
                icon={stances[s].icon}
                name={stances[s].name}
                cost={many ? costs.group : costs.stance}
                on={squads.every((x) => x.stance === s)}
                onTap={() => on.onOrder({ type: "stance", squads: ids, stance: s })}
              />
            ))}
          </>
        )}
        <Order icon="group" name="Разом" on={group} onTap={on.onGroup} />
        {!fleeing && !group && <Order icon="close" name="Сховати" onTap={() => setMore(moreOrders.turn(false))} />}
      </div>
    </div>
  );
}

/** An order: a sign on a round iron plate, its price on the seal. */
function Order(p: { icon: string; name: string; cost?: number; on?: boolean; onTap: () => void }) {
  return (
    <button type="button" className={`fb-order ${p.on ? "on" : ""}`} onClick={p.onTap} aria-pressed={p.on}>
      <i>
        <Icon name={p.icon} size={27} />
      </i>
      <span>{p.name}</span>
      {p.cost !== undefined && <em>{p.cost}</em>}
    </button>
  );
}
