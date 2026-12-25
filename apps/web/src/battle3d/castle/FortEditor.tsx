import {
  type FortPlan,
  type FortView,
  fortProblemWords,
  redrawFort,
  repairPrice,
  strategyIds,
} from "@atlas/battle/field";
import {
  type Army,
  type Balances,
  type FortPiece,
  fortLimits,
  type ResourceId,
  type StructureKind,
} from "@atlas/shared";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { lacking, Price } from "../../ui/Resource";
import { type Roster, fortRules as rules } from "../data";
import { Icon } from "../icons";
import { SquadPicker } from "../SquadPicker";
import { doctrines } from "../words";
import { drawingOf, keepDrawing } from "./draft";
import { drawPlan, windowOf } from "./draw";
import { loadPaints, type Paints, paintLand } from "./land";
import {
  affordable,
  anyAt,
  type GridPoint,
  groundOf,
  pieceAt,
  put,
  type Spot,
  sameFort,
  strokeOf,
  type Tool,
  without,
} from "./plan";
import "../battle3d.css";
import "./castle.css";

const tools: ReadonlyArray<{ id: StructureKind; name: string; about: string }> = [
  { id: "fence", name: "Паркан", about: "Веди пальцем по лініях. Темні будинки теж стримують ворога." },
  { id: "gate", name: "Ворота", about: "Свої проходять, чужі мусять ламати." },
  { id: "archer-tower", name: "Вежа", about: "Стрільці б'ють на 80 метрів." },
  { id: "cannon", name: "Гармата", about: "Б'є на 120 метрів по юрбі, але рідко й не впритул." },
  { id: "moat", name: "Рів", about: "Сповільнює тих, хто лізе крізь нього." },
  { id: "trap", name: "Пастка", about: "Ворог бачить її лише тоді, коли вона спрацює." },
];

/** The level of the town hall that lets the first piece of a kind be put up. */
const opensAt = (kind: StructureKind) => rules.limits.findIndex((l) => l[kind] > 0) + 1;

/** What goes out of the purse (`sign` −1) or comes back into it. */
const part = (bill: Partial<Record<ResourceId, number>>, sign: 1 | -1): Partial<Record<ResourceId, number>> =>
  Object.fromEntries(
    Object.entries(bill)
      .filter(([, n]) => n * sign > 0)
      .map(([r, n]) => [r, n * sign]),
  );

const some = (bill: Partial<Record<ResourceId, number>>) => Object.keys(bill).length > 0;

/** The player draws the defence of their castle on the real streets around it. */
export function FortEditor(p: {
  fort: FortView;
  known: Roster;
  home: Army;
  busy: boolean;
  said: string | null;
  /** Above the plan. */
  top?: ReactNode;
  /** Without it nothing is paid for and saved at once: the demo. */
  money: boolean;
  /** What the player has. */
  purse?: Balances | null | undefined;
  onSave: (plan: FortPlan) => void;
  onRepair: () => void;
  onDrill: (plan: FortPlan) => void;
  /** Whom the walls are tried against. */
  drill?: string | undefined;
}) {
  const { fort, known, busy } = p;
  const [drawn, setDrawn] = useState(() => ({ fort, ...drawingOf(fort) }));
  const [tool, setTool] = useState<Tool>("fence");
  const [told, setTold] = useState<string | null>(null);
  // A saved or mended fort comes back from the server.
  const { pieces, garrison, doctrine } = drawn.fort === fort ? drawn : drawingOf(fort);
  const draw = (change: Partial<Pick<FortPlan, "pieces" | "garrison" | "doctrine">>) => {
    const drawing = { pieces, garrison, doctrine, ...change };
    keepDrawing(fort, drawing);
    setDrawn({ fort, ...drawing });
  };
  const buildReady = () => {
    const able = p.money && p.purse ? affordable(fort.pieces, fort.ready, p.purse, rules) : fort.ready;
    draw({ pieces: able });
    const more = able.length > fort.pieces.length;
    setTold(
      able.length >= fort.ready.length
        ? null
        : more
          ? "Поставлено те, на що вистачає. Решту додаси згодом."
          : "Поки не вистачає навіть на паркан. Дерево лежить у скринях і лігвах.",
    );
  };

  const ground = useMemo(() => groundOf(fort), [fort]);
  const limits = fortLimits(rules, fort.townHall);
  const plan: FortPlan = { pieces: pieces.map(({ broken: _, ...piece }) => piece), garrison, doctrine };
  const { pay } = useMemo(() => redrawFort(fort.pieces, pieces, rules), [fort, pieces]);
  const [cost, back] = [part(pay, -1), part(pay, 1)];
  const short = p.money ? lacking(p.purse, cost) : [];
  const broken = fort.pieces.filter((x) => x.broken).length;
  const dirty =
    !sameFort(fort.pieces, pieces) ||
    doctrine !== fort.doctrine ||
    JSON.stringify(garrison) !== JSON.stringify(fort.garrison);
  const locked = busy || fort.besieged;
  const about = tools.find((t) => t.id === tool);
  const militia = fort.militia.map((m) => `${known.troops[m.troop]?.name ?? m.troop} ${m.count}`);

  return (
    <>
      <div className="fb-hall-body">
        {p.top}
        <div className="fc">
          <div className="fc-plan">
            <div className="fc-tools" role="radiogroup" aria-label="Що ставити">
              {tools.map((t) => (
                // biome-ignore lint/a11y/useSemanticElements: a palette of tools with pictures, not dots
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={tool === t.id}
                  aria-label={t.name}
                  className={`${tool === t.id ? "on" : ""} ${limits[t.id] === 0 ? "later" : ""}`}
                  onClick={() => {
                    setTool(t.id);
                    setTold(null);
                  }}
                >
                  <Icon name={t.id} size={30} />
                  {limits[t.id] > 0 && (
                    <small>
                      {pieces.filter((x) => x.kind === t.id).length}/{limits[t.id]}
                    </small>
                  )}
                </button>
              ))}
              {/* biome-ignore lint/a11y/useSemanticElements: one of the tools above */}
              <button
                type="button"
                role="radio"
                aria-checked={tool === "erase"}
                aria-label="Прибрати"
                className={tool === "erase" ? "on" : ""}
                onClick={() => {
                  setTool("erase");
                  setTold(null);
                }}
              >
                <Icon name="shovel" size={34} />
              </button>
            </div>
            <div className="fc-under">
              <p role="status" className={told ? "bad" : ""}>
                {told ? (
                  told
                ) : (
                  <>
                    <b>{about?.name ?? "Прибрати"}</b>
                    {about && p.money && <Price of={rules.cost[about.id]} purse={p.purse} />}
                    <small>
                      {about && limits[about.id] === 0 && `З ратушею рівня ${opensAt(about.id)}. `}
                      {about?.about ??
                        `Торкнись того, що треба прибрати.${p.money ? ` Вертається ${rules.refundShare}% ціни.` : ""}`}
                    </small>
                  </>
                )}
              </p>
              <button type="button" className="fb-quiet" disabled={locked} onClick={buildReady}>
                Розставити
              </button>
            </div>
            <div className="ui-framed">
              <Plan
                fort={fort}
                ground={ground}
                pieces={pieces}
                tool={tool}
                ranges={{
                  "archer-tower": known.context.rules.structures["archer-tower"].range,
                  cannon: known.context.rules.structures.cannon.range,
                }}
                locked={locked}
                onPieces={(next) => {
                  setTold(null);
                  draw({ pieces: next });
                }}
                onProblem={setTold}
              />
            </div>
          </div>
          <div className="fc-side">
            {broken > 0 && (
              <div className="fc-broken">
                <p>
                  Зламано укріплень: {broken}. Ремонт: <Price of={repairPrice(fort.pieces, rules)} />
                </p>
                <button type="button" className="fb-quiet" disabled={locked} onClick={p.onRepair}>
                  Полагодити
                </button>
              </div>
            )}
            <section className="fb-army">
              <SquadPicker
                title="Залога"
                home={p.home}
                known={known}
                squads={garrison}
                most={rules.garrison.most}
                onSquads={(next) => draw({ garrison: next })}
              />
              <p className="fb-hint">
                {garrison.length === 0 ? "Залоги ще немає. " : "Хто саме тоді вдома, стане на стіни. "}
                Містяни стануть самі: {militia.join(", ")}.
              </p>
            </section>
            <section className="fb-army">
              <div className="fb-army-head">
                <h2>Як тримають замок</h2>
              </div>
              <div className="fb-doctrines">
                {strategyIds.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={d === doctrine ? "on" : ""}
                    onClick={() => draw({ doctrine: d })}
                  >
                    {doctrines[d].name}
                  </button>
                ))}
              </div>
              <p className="fb-hint">
                {doctrines[doctrine].about} Тебе в облогу може не бути, тож залога вирішує сама.
              </p>
            </section>
          </div>
        </div>
        {fort.besieged && <p role="alert">Замок в облозі. Перебудовувати можна, коли вона скінчиться.</p>}
        {p.said && <p role="alert">{p.said}</p>}
      </div>
      <footer className="fc-foot">
        {p.money && dirty && (
          <small>
            {some(cost) && (
              <>
                Коштує <Price of={cost} purse={p.purse} />{" "}
              </>
            )}
            {some(back) && (
              <>
                Повернеться <Price of={back} />
              </>
            )}
            {!some(cost) && !some(back) && "Ці зміни безплатні."}
          </small>
        )}
        <button type="button" className="fb-quiet" disabled={busy} onClick={() => p.onDrill(plan)}>
          {p.drill ?? "Випробувати"}
        </button>
        <button
          type="button"
          className="fb-main"
          disabled={locked || !dirty || short.length > 0}
          onClick={() => p.onSave(plan)}
        >
          {short.length > 0 ? "Бракує" : dirty ? "Зберегти" : "Збережено"}
        </button>
      </footer>
    </>
  );
}

function Plan(p: {
  fort: FortView;
  ground: ReturnType<typeof groundOf>;
  pieces: readonly FortPiece[];
  tool: Tool;
  ranges: Partial<Record<StructureKind, number>>;
  locked: boolean;
  onPieces: (pieces: FortPiece[]) => void;
  onProblem: (text: string) => void;
}) {
  const { fort, ground, pieces, tool, ranges, locked } = p;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pixels, setPixels] = useState(0);
  const window_ = useMemo(() => windowOf(fort, rules), [fort]);
  const [paints, setPaints] = useState<Paints | null>(null);
  useEffect(() => {
    let gone = false;
    // The plain map serves until the paintings are here, or without them.
    loadPaints().then(
      (all) => !gone && setPaints(all),
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, []);
  const land = useMemo(
    () => (pixels > 0 ? paintLand(fort.map, pixels, window_, paints) : null),
    [fort, pixels, window_, paints],
  );
  /** The latest plan: several moves of a finger may come before the screen is drawn again. */
  const now = useRef(pieces);
  now.current = pieces;
  /** What this stroke does, and the places it has already been to. */
  const stroke = useRef<{ adds: boolean; seen: Set<string>; way: ReturnType<typeof strokeOf> | null } | null>(null);

  useEffect(() => {
    const board = canvas.current;
    if (!board) return;
    const fit = () => setPixels(Math.round(board.clientWidth * Math.min(2, window.devicePixelRatio)));
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(board);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c || !land) return;
    const ringed = tool === "archer-tower" || tool === "cannon" ? tool : null;
    drawPlan(c, { fort, pieces, rules, land, pixels, ringed, ranges, under: null });
  }, [fort, pieces, land, pixels, tool, ranges]);

  const pointOf = (e: React.PointerEvent<HTMLCanvasElement>): GridPoint => {
    const box = e.currentTarget.getBoundingClientRect();
    const half = (rules.cells * rules.step) / 2;
    const on = (at: number, low: number, long: number, from: number, middle: number) =>
      (from + ((at - low) / long) * window_.size - (middle - half)) / rules.step;
    return {
      x: on(e.clientX, box.left, box.width, window_.x, fort.castle.x),
      y: on(e.clientY, box.top, box.height, window_.y, fort.castle.y),
    };
  };
  const change = (next: FortPiece[]) => {
    now.current = next;
    p.onPieces(next);
  };
  const wipe = (at: GridPoint, moving: boolean) => {
    const found = anyAt(now.current, at, rules, moving);
    if (found) change(without(now.current, found));
  };
  const touch = (spot: Spot, moving: boolean) => {
    const own = stroke.current;
    if (!own) return;
    const key = `${spot.x}:${spot.y}:${spot.dir}`;
    if (own.seen.has(key)) return;
    own.seen.add(key);
    const there = pieceAt(now.current, spot);
    // A touch on what is there takes it away; the rest of the stroke does the same.
    if (own.seen.size === 1) own.adds = there?.kind !== spot.kind;
    if (!own.adds) {
      if (there?.kind === spot.kind) change(without(now.current, there));
      return;
    }
    if (there?.kind === spot.kind) return;
    const done = put(now.current, spot, { ground, fort, rules });
    if ("pieces" in done) change(done.pieces);
    else if (!moving || done.problem === "too-many") p.onProblem(fortProblemWords[done.problem]);
  };

  return (
    <canvas
      ref={canvas}
      width={pixels}
      height={pixels}
      className="fc-canvas"
      aria-label="План укріплень довкола замку"
      onPointerDown={(e) => {
        if (locked || !e.isPrimary) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const at = pointOf(e);
        stroke.current = { adds: true, seen: new Set(), way: tool === "erase" ? null : strokeOf(tool, at, rules) };
        if (tool === "erase") wipe(at, false);
      }}
      onPointerMove={(e) => {
        const own = stroke.current;
        if (!own || !e.isPrimary) return;
        const at = pointOf(e);
        if (own.way) for (const spot of own.way.move(at)) touch(spot, true);
        else wipe(at, true);
      }}
      onPointerUp={() => {
        for (const spot of stroke.current?.way?.end() ?? []) touch(spot, false);
        stroke.current = null;
      }}
      onPointerCancel={() => {
        stroke.current = null;
      }}
    />
  );
}
