import type { PlayerNation } from "@atlas/shared";
import { nations } from "../battle3d/words";

/**
 * A pennant on a pole: whose guard stands there. Every nation has a colour and a shape of its own, so that it is known
 * without colours too. How strong the guard is, the card of the place says: a number on the map only raises questions.
 * Drawn in a box of 60 by 74; the map and the pages draw the same.
 */
const cloths: Record<PlayerNation, { shape: string; color: string; middle: number }> = {
  volnytsia: { shape: "M9 5H58L47 23L58 41H9Z", color: "#b8322a", middle: 29 },
  kniazivstvo: { shape: "M9 5H54V41L43 34L31.500 41L20 34L9 41Z", color: "#2c5aa0", middle: 31.5 },
  zona: { shape: "M9 3L59 22L9 41Z", color: "#c2641c", middle: 24 },
};
const POLE = "M7 2V72";
const BOX = { wide: 60, high: 74 };
const EDGE = { own: "#ffd98a", other: "#1d1916" };
const DIGIT = "800 25px Alegreya, Georgia, serif";
/** Of a number in the middle of the cloth. */
const LINE = 22;

export function GuardSign(p: {
  nation: PlayerNation;
  own?: boolean;
  size?: number;
  /** How many places it holds, where they are counted. */
  count?: number;
}) {
  const { nation, own = false, size = 30, count } = p;
  const { shape, color, middle } = cloths[nation];
  return (
    <svg
      className="gd-sign"
      width={size}
      height={Math.round((size * BOX.high) / BOX.wide)}
      viewBox={`-2 -1 ${BOX.wide + 4} ${BOX.high + 2}`}
      role="img"
      aria-label={count === undefined ? nations[nation] : `${nations[nation]}: ${count}`}
    >
      <path d={POLE} fill="none" stroke="#1d1916" strokeWidth={7} strokeLinecap="round" />
      <path d={POLE} fill="none" stroke="#a98a55" strokeWidth={3.5} strokeLinecap="round" />
      <g>
        <path d={shape} fill={color} stroke={own ? EDGE.own : EDGE.other} strokeWidth={3} strokeLinejoin="round" />
        {count !== undefined && (
          <text x={middle} y={LINE + 8.5} textAnchor="middle" fill="#fff3dc" style={{ font: DIGIT }}>
            {count}
          </text>
        )}
      </g>
    </svg>
  );
}

/** The same on the canvas of a map icon, its upper left corner at `x`, `y`. */
export function paintGuard(g: CanvasRenderingContext2D, nation: PlayerNation, own: boolean, x: number, y: number) {
  const { shape, color } = cloths[nation];
  const [pole, cloth] = [new Path2D(POLE), new Path2D(shape)];
  g.save();
  g.translate(x, y);
  g.lineCap = g.lineJoin = "round";
  g.strokeStyle = "#1d1916";
  g.lineWidth = 7;
  g.stroke(pole);
  g.shadowColor = "transparent";
  g.strokeStyle = "#a98a55";
  g.lineWidth = 3.5;
  g.stroke(pole);
  g.fillStyle = color;
  g.fill(cloth);
  g.strokeStyle = own ? EDGE.own : EDGE.other;
  g.lineWidth = own ? 4 : 3;
  g.stroke(cloth);
  g.restore();
}
