import {
  type FortPlan,
  type FortView,
  fromSide,
  type NightPlan,
  redrawFort,
  repairPrice,
  walkersFrom,
  walledIn,
} from "@atlas/battle/field";
import {
  type Balances,
  type CastleSide,
  type FieldScenario,
  type FortPiece,
  fortLimits,
  type ResourceId,
  type StructureKind,
} from "@atlas/shared";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { lacking, Price } from "../../ui/Resource";
import { clock } from "../../ui/words";
import { type Roster, fortRules as rules } from "../data";
import { Icon } from "../icons";
import { watchSays } from "../online/watch";
import { Board } from "./Board";
import { drawingOf, keepDrawing } from "./draft";
import { Garrison } from "./Garrison";
import { affordable, gapsOf, groundOf, sameFort, type Tool, whyNot } from "./plan";
import { guarded, openSides } from "./sides";
import { laterNights, trialOf } from "./trial";
import { Watch } from "./Watch";
import { useWatchman } from "./watchman";
import "../battle3d.css";
import "./castle.css";

const tools: ReadonlyArray<{ id: StructureKind; name: string; about: string }> = [
  { id: "fence", name: "Паркан", about: "Веди пальцем довкола твердині. Будинки теж стримують ворога." },
  { id: "gate", name: "Ворота", about: "Свої проходять, чужі мусять ламати." },
  { id: "archer-tower", name: "Вежа", about: "Стрільці б'ють на 80 метрів." },
  { id: "cannon", name: "Гармата", about: "Б'є на 120 метрів по юрбі, але рідко й не впритул." },
  { id: "moat", name: "Рів", about: "Сповільнює тих, хто лізе крізь нього." },
  { id: "trap", name: "Пастка", about: "Ворог бачить її лише тоді, коли вона спрацює." },
];
const shovel = { name: "Лопата", about: "Веди по тому, що треба прибрати." };
/** Quarter turns of the needle. */
const quarter: Record<CastleSide, number> = { north: 0, east: 90, south: 180, west: 270 };

/** What the chosen tool does is told for so long, milliseconds. */
const TIP_MS = 4_500;
/** So many steps back are remembered. */
const STEPS = 30;
/** So far ahead the watchman looks, nights. */
const WEEK = 7;

/** What goes out of the purse (`sign` −1) or comes back into it. */
const part = (bill: Partial<Record<ResourceId, number>>, sign: 1 | -1): Partial<Record<ResourceId, number>> =>
  Object.fromEntries(
    Object.entries(bill)
      .filter(([, n]) => n * sign > 0)
      .map(([r, n]) => [r, n * sign]),
  );

const some = (bill: Partial<Record<ResourceId, number>>) => Object.keys(bill).length > 0;

/** The player draws the defence of their castle on the real streets around it, and the watchman says if it holds. */
export function FortEditor(p: {
  fort: FortView;
  known: Roster;
  /** Those who stand in the castle: they meet a siege. */
  garrison: FortView["garrison"];
  /** Where they are changed. */
  board?: ReactNode;
  busy: boolean;
  said: string | null;
  /** Without it nothing is paid for and saved at once: the demo. */
  money: boolean;
  /** What the player has. */
  purse?: Balances | null | undefined;
  /** Who comes tonight; without a night the walls are tried by a horde that only trains. */
  night?: NightPlan | null;
  onSave: (plan: FortPlan) => void;
  onRepair: () => void;
  onDrill: (plan: FortPlan, trial: FieldScenario) => void;
  /** Back to the yard. */
  onBack?: () => void;
}) {
  const { fort, known, busy, garrison } = p;
  const [drawn, setDrawn] = useState(() => ({ fort, ...drawingOf(fort) }));
  const [steps, setSteps] = useState<FortPiece[][]>([]);
  const [tool, setTool] = useState<Tool>("fence");
  const [told, setTold] = useState<string | null>(null);
  /** What was said of a side of the castle. */
  const [note, setNote] = useState<string | null>(null);
  const [tip, setTip] = useState(true);
  const [people, setPeople] = useState(false);
  /** The side the walls are tried from: the night comes by the usual one, a neighbour chooses. */
  const [from, setFrom] = useState(fort.side);
  // A saved or mended fort comes back from the server.
  const { pieces, doctrine } = drawn.fort === fort ? drawn : drawingOf(fort);
  const draw = (change: Partial<Pick<FortPlan, "pieces" | "doctrine">>) => {
    const drawing = { pieces, doctrine, ...change };
    keepDrawing(fort, drawing);
    setDrawn({ fort, ...drawing });
  };
  const remember = () => {
    setTold(null);
    setNote(null);
    setTip(false);
    setSteps((all) => (all.at(-1) === pieces ? all : [...all.slice(1 - STEPS), pieces]));
  };
  const choose = (id: Tool) => {
    setTool(id);
    setTold(null);
    setNote(null);
    setTip(true);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: a newly chosen tool is told about for as long as the first
  useEffect(() => {
    if (!tip) return;
    const timer = setTimeout(() => setTip(false), TIP_MS);
    return () => clearTimeout(timer);
  }, [tip, tool]);

  const ground = useMemo(() => groundOf(fort), [fort]);
  const limits = fortLimits(rules, fort.masonry);
  const plan: FortPlan = { pieces: pieces.map(({ broken: _, ...piece }) => piece), doctrine };
  const { pay, pieces: standing } = useMemo(() => redrawFort(fort.pieces, pieces, rules), [fort, pieces]);
  const [cost, back] = [part(pay, -1), part(pay, 1)];
  const short = p.money ? lacking(p.purse, cost) : [];
  const broken = fort.pieces.filter((x) => x.broken).length;
  const dirty = !sameFort(fort.pieces, pieces) || doctrine !== fort.doctrine;
  const locked = busy || fort.besieged;

  const walled = useMemo(
    () => walledIn(ground, standing, fort.castle, walkersFrom(fort), rules),
    [ground, standing, fort],
  );
  const gaps = useMemo(
    () => (walled ? [] : gapsOf(standing, { ground, fort, rules })),
    [walled, standing, ground, fort],
  );
  const left = (kind: StructureKind) => limits[kind] - standing.filter((x) => x.kind === kind).length;
  const night = from === fort.side ? (p.night ?? null) : null;
  const around = { known, garrison, night, from };
  const standingPlan = { ...plan, pieces: standing };
  const watch = useWatchman({
    map: fort.map,
    tonight: trialOf(fort, standingPlan, around),
    later: laterNights(fort, standingPlan, around, WEEK - 1),
    context: known.context,
    tries: night?.odds.tries ?? 5,
    // Nobody has tried the walls of a demo yet.
    known: dirty || !p.money ? null : (night?.odds ?? null),
  });
  const said = watch.last?.word;
  const sure = said && (night ? said.nights >= WEEK : watchSays(said.odds).tone === "good");
  // Nobody is warned of a gap they have nothing to close with, nor while the walls do their work.
  const holes = left("fence") > 0 && !sure ? gaps : [];

  const able = p.money && p.purse ? affordable(fort.pieces, fort.ready, p.purse, rules) : fort.ready;
  const buildReady = () => {
    remember();
    draw({ pieces: able });
    if (able.length >= fort.ready.length) return;
    setTold(
      able.length > fort.pieces.length
        ? "Стоїть те, на що вистачає. Знак оклику: тут ворог ще пройде."
        : "Поки не вистачає навіть на паркан. Дерево лежить у скринях і лігвах.",
    );
  };
  /** Help is offered to whoever has hardly begun; after that the hand of the player is better. */
  const helps = !locked && broken === 0 && pieces.length < able.length / 2;
  const about = tools.find((t) => t.id === tool) ?? shovel;
  const open = openSides(fort.ways);
  const turnTo = () => {
    const next = open[(open.indexOf(from) + 1) % open.length] ?? fort.side;
    setFrom(next);
    setTip(false);
    setTold(null);
    const who = next === fort.side ? "Звідси приходить орда." : "Сусід може почати облогу й звідси.";
    setNote(`${who} ${guarded(fort.ways)}`);
  };
  const fighters = [...garrison, ...fort.militia].reduce((sum, s) => sum + s.count, 0);
  const word = fort.besieged ? "Замок в облозі. Перебудовувати можна, коли вона скінчиться." : (p.said ?? told);

  return (
    <>
      <Board
        fort={fort}
        ground={ground}
        pieces={standing}
        from={from}
        gaps={holes}
        tool={tool}
        locked={locked}
        onStroke={remember}
        onPieces={(next) => draw({ pieces: next })}
        onProblem={setTold}
      >
        {p.onBack && (
          <button type="button" className="fb-round fc-back" aria-label="До подвір'я" onClick={p.onBack}>
            <Icon name="back" />
          </button>
        )}
        {night ? (
          <a className="ui-plate fc-enemy" href="#/battles/night">
            <Icon name={`horde-${night.horde.id}`} size={36} />
            <b>{night.horde.name}</b>
            <small>
              {fromSide[from]}, о {clock(night.strikesAt)}
            </small>
          </a>
        ) : (
          <p className="ui-plate fc-enemy">
            <b>
              {from === fort.side ? "Ворог" : "Облога"} {fromSide[from]}
            </b>
          </p>
        )}
        {open.length > 1 && (
          <button type="button" className="fb-round fc-turn" aria-label="Глянути з іншого боку" onClick={turnTo}>
            <span style={{ rotate: `${quarter[from]}deg` }}>
              <Icon name="needle" size={24} />
            </span>
          </button>
        )}
        {steps.length > 0 && !locked && (
          <button
            type="button"
            className="fb-round fc-undo"
            aria-label="Повернути, як було"
            onClick={() => {
              draw({ pieces: steps.at(-1) as FortPiece[] });
              setSteps(steps.slice(0, -1));
              setTold(null);
            }}
          >
            <Icon name="undo" />
          </button>
        )}
        <div className="fc-low">
          {word ? (
            <p role="alert" className="fc-word">
              {word}
            </p>
          ) : (
            !helps &&
            (note ? (
              <p className="fc-word tip">{note}</p>
            ) : tip ? (
              <p className="fc-word tip">
                <b>{about.name}.</b> {about.about}
              </p>
            ) : (
              holes.length > 0 && <p className="fc-word tip">Де знак оклику, там паркан не зімкнувся: ворог пройде.</p>
            ))
          )}
          {broken > 0 && !fort.besieged && (
            <p className="ui-plate fc-mend">
              Зламано: {broken}
              <Price of={repairPrice(fort.pieces, rules)} purse={p.purse} />
              <button type="button" className="fb-quiet" disabled={busy} onClick={p.onRepair}>
                Полагодити
              </button>
            </p>
          )}
          {helps && (
            <button type="button" className="fb-quiet" onClick={buildReady}>
              Розставити за мене
            </button>
          )}
        </div>
      </Board>
      <div className="fc-desk">
        <div className="fc-watch">
          <Watch {...watch} week={night ? WEEK : 0} />
          <button type="button" className="fb-quiet" onClick={() => setPeople(true)}>
            Залога <b>{fighters}</b>
          </button>
        </div>
        <div className="fc-tools" role="radiogroup" aria-label="Що ставити">
          {[...tools, null].map((t) => {
            const id: Tool = t?.id ?? "erase";
            const later = t !== null && limits[t.id] === 0;
            return (
              // biome-ignore lint/a11y/useSemanticElements: a palette of tools with pictures, not dots
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={tool === id}
                aria-label={(t ?? shovel).name}
                className={`${tool === id ? "on" : ""} ${later || (t && left(t.id) <= 0) ? "later" : ""}`}
                onClick={() => {
                  choose(id);
                  if (t && later) setTold(whyNot("too-many", t.id, fort.masonry, rules));
                }}
              >
                <Icon name={t?.id ?? "shovel"} size={30} />
                {t && !later && <i>{Math.max(0, left(t.id))}</i>}
              </button>
            );
          })}
        </div>
        <p className="fc-price">
          <b>{about.name}</b>
          {tool !== "erase" && p.money && <Price of={rules.cost[tool]} purse={p.purse} />}
          {p.money && (some(cost) || some(back)) && (
            <span>
              <small>{some(cost) ? "разом" : "вернеться"}</small>
              <Price of={some(cost) ? cost : back} purse={some(cost) ? p.purse : null} />
            </span>
          )}
        </p>
        <div className="fc-keys">
          <button
            type="button"
            className="fb-quiet"
            disabled={busy}
            onClick={() => p.onDrill(standingPlan, trialOf(fort, standingPlan, around))}
          >
            {night ? "Проба ночі" : "Проба"}
          </button>
          <button
            type="button"
            className="fb-main"
            disabled={locked || !dirty || short.length > 0}
            onClick={() => {
              setSteps([]);
              p.onSave(plan);
            }}
          >
            {short.length > 0 ? "Бракує" : dirty ? "Зберегти" : "Збережено"}
          </button>
        </div>
      </div>
      {people && (
        <Garrison
          fort={fort}
          known={known}
          garrison={garrison}
          board={p.board}
          doctrine={doctrine}
          onChange={draw}
          onClose={() => setPeople(false)}
        />
      )}
    </>
  );
}
