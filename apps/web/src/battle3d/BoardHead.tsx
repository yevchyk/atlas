import { type FieldSide, type FieldView, fightersOf, type Squad } from "@atlas/battle/field";
import type { SpellId } from "@atlas/shared";
import type { Roster } from "./data";
import type { FieldGame } from "./game";
import { Icon } from "./icons";
import { orderSkill } from "./learned";
import { foeOf, scarce } from "./Strike";
import { span, time } from "./time";
import { doing } from "./words";

const aimHints = {
  place: "Торкнись ворога чи місця",
  "own-squad": "Торкнись свого загону",
  hero: "Торкнись знаку ще раз",
};
const tooFar = "Ворог задалеко: підведи героя";

/** Longer names than this are written smaller, letters. */
const LONG = 17;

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
  /** The spell in the hand harms, and there is nobody it could reach. */
  far: boolean;
  auto: boolean;
  /** How a hero's squad stands is shown instead of the spells. */
  tactics: boolean;
  /** The first battle of all: there are no quiet orders to turn the row over to. */
  plain: boolean;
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
          <small>{p.far ? tooFar : aimHints[rule.aim]}</small>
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
  const turns = fight && !p.auto && !p.plain && squads.length === 1 && first?.hero && first.status === "line";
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
        <button type="button" className="fb-stock mana" onClick={() => p.onHero(hero.id)}>
          <small>Снага</small>
          <b>
            <i />
            {view.sides[side].mana}
          </b>
        </button>
      )}
      {fight && scarce(view.sides[side], game.tickSeconds) && <Points view={view} side={side} game={game} />}
    </header>
  );
}

/** Orders in stock: the same stone that stands on the key as its price; the next one fills up before the eyes. */
function Points({ view, side, game }: { view: FieldView; side: FieldSide; game: FieldGame }) {
  const { points, cap } = view.sides[side];
  const gone = view.tick % game.pointEvery;
  const wait = (game.pointEvery - gone) * game.tickSeconds;
  const fills = points < cap;
  return (
    <div
      className="fb-stock points"
      role="img"
      aria-label={`Наказів: ${points} з ${cap}${fills ? `, ще один за ${time(wait)}` : ""}`}
    >
      <small>{fills && game.tickSeconds > 10 ? `+1 за ${span(wait)}` : "Накази"}</small>
      <b>
        <i>{fills && <s style={{ height: `${100 - (100 * gone) / game.pointEvery}%` }} />}</i>
        {points}
        <span>/{cap}</span>
      </b>
    </div>
  );
}
