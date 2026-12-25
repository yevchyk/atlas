import type { FieldSide, FieldView } from "@atlas/battle/field";
import type { FieldMap } from "@atlas/shared";
import { useEffect, useRef, useState } from "react";
import type { FieldScene } from "./view";
import { sideColors } from "./view";

const pixels = 320;
/** The opened map folds by itself so long after the last touch, milliseconds. */
const OPEN_MS = 1_600;

/** Streets, water and houses from above: the whole field, or a square `window` of it. */
export function drawLand(map: FieldMap, pixels: number, window = { x: 0, y: 0, size: map.size }): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = pixels;
  const c = canvas.getContext("2d");
  if (!c) return canvas;
  const k = pixels / window.size;
  const trace = (flat: readonly number[]) => {
    c.beginPath();
    for (let i = 0; i + 1 < flat.length; i += 2) c.lineTo((flat[i] as number) * k, (flat[i + 1] as number) * k);
  };
  c.fillStyle = "#4a5440";
  c.fillRect(0, 0, pixels, pixels);
  c.translate(-window.x * k, -window.y * k);
  const fill = (list: readonly (readonly number[])[], color: string) => {
    c.fillStyle = color;
    for (const p of list) {
      trace(p);
      c.fill();
    }
  };
  fill(map.parks, "#3f5a3c");
  fill(map.squares, "#8b8371");
  for (const s of map.streets) {
    trace(s.line);
    c.strokeStyle = s.kind === "path" ? "#6d6450" : "#8b8371";
    c.lineWidth = Math.max(1, s.width * k);
    c.stroke();
  }
  fill(map.water, "#2e5a66");
  for (const b of map.bridges) {
    trace(b.line);
    c.strokeStyle = "#b08a5c";
    c.lineWidth = b.width * k;
    c.stroke();
  }
  fill(
    map.buildings.map((b) => b.outline),
    "#28302f",
  );
  return canvas;
}

/** The whole field in a corner: who is where and what the camera sees. A touch unfolds it, the next one flies there. */
export function MiniMap(p: {
  map: FieldMap;
  view: FieldView;
  side: FieldSide;
  chosen: readonly string[];
  scene: () => FieldScene | null;
}) {
  const { map, view, side, chosen, scene } = p;
  const canvas = useRef<HTMLCanvasElement>(null);
  const land = useRef<HTMLCanvasElement | null>(null);
  const state = useRef({ view, chosen });
  state.current = { view, chosen };

  useEffect(() => {
    land.current = drawLand(map, pixels);
    const c = canvas.current?.getContext("2d");
    if (!c) return;
    const k = pixels / map.size;
    const half = map.size / 200;
    const draw = () => {
      if (land.current) c.drawImage(land.current, 0, 0);
      const now = state.current;
      const eye = scene()?.camera;
      if (eye) {
        const box = eye.corners();
        if (box) {
          c.beginPath();
          for (const q of box) c.lineTo((q.x + half) * 100 * k, (q.z + half) * 100 * k);
          c.closePath();
          c.strokeStyle = "rgba(241,234,217,0.85)";
          c.lineWidth = 4;
          c.stroke();
          c.fillStyle = "rgba(241,234,217,0.1)";
          c.fill();
        }
      }
      for (const t of now.view.structures) {
        if (t.hp <= 0 || t.kind === "trap") continue;
        c.strokeStyle = "#d8c49c";
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(t.a.x * k, t.a.y * k);
        c.lineTo(t.b.x * k + 1, t.b.y * k + 1);
        c.stroke();
      }
      for (const s of now.view.squads) {
        if (s.status === "dead" || s.status === "gone") continue;
        const own = s.side === side;
        c.beginPath();
        c.arc(s.x * k, s.y * k, now.chosen.includes(s.id) ? 13 : 10, 0, Math.PI * 2);
        c.fillStyle = now.chosen.includes(s.id) ? sideColors.chosen : own ? sideColors.own : sideColors.foe;
        c.globalAlpha = s.status === "fleeing" ? 0.45 : 1;
        c.fill();
        c.globalAlpha = 1;
        c.strokeStyle = "rgba(10,20,24,0.8)";
        c.lineWidth = 2;
        c.stroke();
      }
    };
    draw();
    const timer = setInterval(draw, 160);
    return () => clearInterval(timer);
  }, [map, side, scene]);

  const [open, setOpen] = useState(false);
  const folds = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(folds.current ?? undefined), []);
  /** The finger that has unfolded the map does not steer yet. */
  const fresh = useRef(false);
  const go = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.type === "pointermove" && (e.buttons === 0 || fresh.current)) return;
    clearTimeout(folds.current ?? undefined);
    folds.current = setTimeout(() => setOpen(false), OPEN_MS);
    if (e.type === "pointerdown") {
      fresh.current = !open && e.currentTarget.offsetWidth < 100;
      setOpen(true);
      if (fresh.current) return;
    }
    const box = e.currentTarget.getBoundingClientRect();
    const half = map.size / 200;
    scene()?.camera.look(
      ((e.clientX - box.left) / box.width) * half * 2 - half,
      ((e.clientY - box.top) / box.height) * half * 2 - half,
    );
  };
  return (
    <canvas
      ref={canvas}
      width={pixels}
      height={pixels}
      className={`fb-map ${open ? "open" : ""}`}
      onPointerDown={go}
      onPointerMove={go}
      aria-label="Карта поля"
    />
  );
}
