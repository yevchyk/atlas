import { type FieldSide, type FieldView, fightersOf, type Squad } from "@atlas/battle/field";
import type { SpellId } from "@atlas/shared";
import type { Roster } from "./data";
import type { FieldGame } from "./game";
import { Icon } from "./icons";
import { orderSkill } from "./learned";
import { foeOf } from "./Strike";
import { span, time } from "./time";
import { doing } from "./words";

const aimHints = {
  place: "Торкнись ворога чи місця",
  "own-squad": "Торкнись свого загону",
  hero: "Торкнись знаку ще раз",
};

/** Longer names than this are written smaller, letters. */
const LONG = 13;

/** The upper edge of the board: whom it speaks about, the mana, and the orders in stock. */
export function BoardHead(p: {
  view: FieldView;
  side: FieldSide;
  game: FieldGame;
  roster: Roster;
  /** What the own army is called. */
  name: string;
  squads: readonly Squad[];
  group: boolean;
  aim: SpellId | null;
  auto: boolean;
  /** How a hero's squad stands is shown instead of the spells. */
  tactics: boolean;
  /** A lesson is about the orders in stock. */
  guide: boolean;
  onTactics: () => void;
  onHero: (squad: string) => void;
  /** Puts the spell away. */
  onDrop: () => void;
}) {
  const { view, side, game, roster, squads, aim } = p;
  const { rules, troops } = roster.context;
  const [first] = squads;
  const fight = view.phase === "fight" && !game.watching;
  const hero = view.squads.find((s) => s.side === side && s.hero && s.status === "line");
  const rule = aim ? rules.spells[aim] : undefined;
  if (rule)
    return (
      <header className="fb-head">
        <p className="fb-who">
          <b>{rule.name}</b>
          <small>{aimHints[rule.aim]}</small>
        </p>
        <button type="button" className="fb-drop" onClick={p.onDrop} aria-label="Відкласти чари">
          <Icon name="close" size={16} />
        </button>
      </header>
    );

  const men = view.squads.reduce((sum, s) => {
    const troop = troops[s.troop];
    return s.side === side && s.status === "line" && troop ? sum + fightersOf(s, troop) : sum;
  }, 0);
  const foe = first ? (foeOf(first, view)?.name ?? null) : null;
  const [name, about] =
    view.phase === "deploy"
      ? [p.name, game.watching ? "залога б'ється сама" : "загони можна перетягнути"]
      : game.watching
        ? [p.name, "залога б'ється сама"]
        : p.group && squads.length < rules.command.groupMax
          ? [`Разом: ${squads.length}`, "торкайся ще загонів"]
          : squads.length > 1
            ? [`Разом: ${squads.length}`, squads.map((s) => s.name).join(", ")]
            : first
              ? [
                  first.hero?.name ?? first.name,
                  orderSkill.known() || first.status === "fleeing" ? doing(first, foe) : "торкнись поля чи ворога",
                ]
              : [p.name, p.auto ? "веде отаман" : orderSkill.known() ? `у строю ${men}` : "торкнись загону"];
  const text = (
    <>
      <b className={name.length > LONG ? "long" : undefined}>{name}</b>
      <small>{about}</small>
    </>
  );
  // Spells take the place of the quiet orders of a hero's squad: its name turns the row over.
  const turns = fight && !p.auto && squads.length === 1 && first?.hero && first.status === "line";
  return (
    <header className="fb-head">
      {turns ? (
        <button type="button" className="fb-who" onClick={p.onTactics} aria-pressed={p.tactics}>
          {text}
          <Icon name={p.tactics ? "star" : "menu"} size={12} />
        </button>
      ) : (
        <p className="fb-who">{text}</p>
      )}
      {fight && hero && (
        <button type="button" className="fb-mana" onClick={() => p.onHero(hero.id)} aria-label="Мана героя">
          {view.sides[side].mana}
        </button>
      )}
      {fight && <Gems view={view} side={side} game={game} guide={p.guide} />}
    </header>
  );
}

/** Orders in stock: cut stones; the next one fills up before the eyes. */
function Gems(p: { view: FieldView; side: FieldSide; game: FieldGame; guide: boolean }) {
  const { view, side, game } = p;
  const { points, cap } = view.sides[side];
  const gone = view.tick % game.pointEvery;
  const wait = (game.pointEvery - gone) * game.tickSeconds;
  return (
    <div
      className={`fb-gems ${p.guide ? "guide" : ""}`}
      role="img"
      aria-label={`Наказів: ${points} з ${cap}${points < cap ? `, ще один за ${time(wait)}` : ""}`}
    >
      {Array.from({ length: cap }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: stones are a counter, their order is their identity
        <i key={i} className={i < points ? "full" : ""}>
          {i === points && <s style={{ height: `${(100 * gone) / game.pointEvery}%` }} />}
        </i>
      ))}
      {points < cap && game.tickSeconds > 10 && <small>+1 за {span(wait)}</small>}
    </div>
  );
}
