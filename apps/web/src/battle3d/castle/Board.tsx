import type { FortView } from "@atlas/battle/field";
import { type FortPiece, isWall } from "@atlas/shared";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { sound } from "../../sound/player";
import { fortRules as rules } from "../data";
import { drawPlan, halfOf, SETTLE_MS, sideOf, viewOf } from "./draw";
import { paintLand } from "./land";
import { useBoardPictures } from "./pictures";
import {
  anyAt,
  type GridPoint,
  keyOf,
  type Place,
  pieceAt,
  put,
  type Spot,
  strokeOf,
  type Tool,
  whyNot,
  without,
} from "./plan";

/** The resources of the player lie over the upper edge, and the sign of the enemy under them, css pixels. */
const COVERED = 62;
const SIGN = 52;
/** Pieces put down together come one after another, milliseconds. */
const ONE_BY_ONE = 45;

/** The yard of the castle from above: walls grow under the finger. */
export function Board(p: {
  fort: FortView;
  ground: Place["ground"];
  pieces: readonly FortPiece[];
  gaps: readonly GridPoint[];
  /** How the enemy comes to the keep past these walls, and how it would come if there were none. */
  way: readonly GridPoint[];
  openWay: readonly GridPoint[];
  tool: Tool;
  locked: boolean;
  /** A stroke begins: what stands now can be brought back. */
  onStroke: () => void;
  onPieces: (pieces: FortPiece[]) => void;
  onProblem: (text: string) => void;
  /** Lies over the picture. */
  children: ReactNode;
}) {
  const { fort, ground, pieces, gaps, way, openWay, tool, locked } = p;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState<{ width: number; height: number; top: number; sign: number } | null>(null);
  const [drawing, setDrawing] = useState(false);
  const pictures = useBoardPictures(fort.nation, fort.townHall);
  // The land stays where it is while the walls are drawn, whichever way they turn the enemy.
  const view = useMemo(
    () => box && viewOf(fort, rules, box, sideOf(openWay, halfOf(fort, rules), rules)),
    [fort, box, openWay],
  );
  const land = useMemo(
    () =>
      view &&
      pictures &&
      paintLand(
        { map: fort.map, grid: ground, keep: fort.castle, yard: halfOf(fort, rules) * rules.step },
        view,
        pictures.paints,
        pictures.sprites,
      ),
    [fort, ground, view, pictures],
  );
  /** The latest plan: several moves of a finger may come before the screen is drawn again. */
  const now = useRef(pieces);
  now.current = pieces;
  /** What this stroke does, and the places it has already been to. */
  const stroke = useRef<{ adds: boolean; seen: Set<string>; way: ReturnType<typeof strokeOf> | null } | null>(null);
  /** When a piece was put down, by its key. */
  const fresh = useRef(new Map<string, number>());
  const before = useRef(pieces);

  useEffect(() => {
    const board = canvas.current;
    if (!board) return;
    const fit = () => {
      const k = Math.min(2, window.devicePixelRatio);
      const [width, height] = [Math.round(board.clientWidth * k), Math.round(board.clientHeight * k)];
      if (width > 0 && height > 0)
        setBox({ width, height, top: Math.round(COVERED * k), sign: Math.round((COVERED + SIGN) * k) });
    };
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(board);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    const old = new Set(before.current.map(keyOf));
    const start = performance.now();
    const added = pieces.filter((piece) => !old.has(keyOf(piece)));
    added.forEach((piece, i) => {
      fresh.current.set(keyOf(piece), start + i * ONE_BY_ONE);
      const heavy = isWall(piece.kind) && piece.kind !== "gate" ? 1 : 0.72;
      sound.play("peg", { wait: (i * ONE_BY_ONE) / 1000, rate: heavy * (0.92 + ((i * 7 + pieces.length) % 5) * 0.04) });
    });
    if (added.length > 0) sound.shake(added.length > 1 ? 24 : 10);
    else if (pieces.length < old.size) sound.play("tap", { rate: 0.7 });
    before.current = pieces;
  }, [pieces]);

  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c || !land || !view || !box || !pictures) return;
    let frame = 0;
    const paint = () => {
      const at = performance.now();
      for (const [key, since] of fresh.current) if (at - since > SETTLE_MS) fresh.current.delete(key);
      drawPlan(c, {
        view,
        land,
        sprites: pictures.sprites,
        fort,
        rules,
        pieces,
        gaps,
        way,
        covered: box.sign,
        drawing,
        fresh: fresh.current,
        now: at,
      });
      if (fresh.current.size > 0) frame = requestAnimationFrame(paint);
    };
    paint();
    return () => cancelAnimationFrame(frame);
  }, [fort, pieces, gaps, way, drawing, land, view, box, pictures]);

  const pointOf = (e: React.PointerEvent<HTMLCanvasElement>): GridPoint => {
    const { left, top, width } = e.currentTarget.getBoundingClientRect();
    if (!view) return { x: -9, y: -9 };
    const scale = view.width / width;
    const middle = rules.cells / 2;
    return {
      x: (view.x + ((e.clientX - left) * scale) / view.k - fort.castle.x) / rules.step + middle,
      y: (view.y + ((e.clientY - top) * scale) / view.k - fort.castle.y) / rules.step + middle,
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
    else if (!moving || done.problem === "too-many") p.onProblem(whyNot(done.problem, spot.kind, fort.townHall, rules));
  };
  const lift = () => {
    stroke.current = null;
    setDrawing(false);
  };

  return (
    <div className="fc-board">
      <canvas
        ref={canvas}
        width={box?.width ?? 1}
        height={box?.height ?? 1}
        className="fc-canvas"
        aria-label="План укріплень довкола замку"
        onPointerDown={(e) => {
          if (locked || !e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const at = pointOf(e);
          p.onStroke();
          setDrawing(true);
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
          lift();
        }}
        onPointerCancel={lift}
      />
      {p.children}
    </div>
  );
}
