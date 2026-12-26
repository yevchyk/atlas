import rules from "../../../../content/world/landmarks.json";
import { waxOf } from "../ui/art";
import { paintGuard } from "./GuardSign";
import { readCode } from "./guards";

/** A wax seal: red once it is in the diary, plain while the sight waits. */
export function SealSign({ kind, own = true, size = 64 }: { kind: string; own?: boolean; size?: number }) {
  const url = waxOf(kind, own) ?? waxOf("sight", own);
  return url && <img className="wax" src={url} width={size} height={size} alt="" draggable={false} />;
}

const SIDE = 116;
/** The pennant of a guard is planted behind the wax and stands above it by so much. */
const HEAD = 40;
/** Pixels of the wax itself: a stamp of one's own is a little larger than one that waits. */
const wide = { own: 92, near: 86, wait: 76 };
/** The little board under a seal. */
const BOARD = { high: 46, font: "800 30px Alegreya, Georgia, serif" };
const nameOf = new Map(rules.kinds.map((k) => [k.id, k.name.split(" на ")[0] as string]));

/**
 * The same for the map: "theatre|own", "theatre|near" that can be taken now and glows, "theatre|own|zona2" with a guard,
 * "theatre|||name" with a board that says what it is, or "castle|||Олеський замок" with the words themselves.
 */
export async function sealOf(name: string): Promise<ImageData | null> {
  const [kind = "", own = "", code = "", named] = name.split("|");
  const guard = readCode(code);
  const url = waxOf(kind, own === "own") ?? waxOf("sight", own === "own");
  const canvas = document.createElement("canvas");
  const g = canvas.getContext("2d");
  if (!g || !url) return null;
  const wax = new Image();
  wax.src = url;
  await Promise.all([wax.decode(), (named || guard) && document.fonts.load(BOARD.font, "Їжак 123")]);
  g.font = BOARD.font;
  const text = named === "name" ? (nameOf.get(kind) ?? "") : (named ?? "");
  const across = text ? Math.ceil(g.measureText(text).width) + 34 : 0;
  // A change of size wipes the canvas with all its settings.
  canvas.width = Math.max(SIDE, across + 8);
  canvas.height = (guard ? HEAD : 0) + (text ? SIDE + BOARD.high - 14 : SIDE);
  if (guard) g.translate(0, HEAD);
  const side = own === "own" ? wide.own : own === "near" ? wide.near : wide.wait;
  const middle = canvas.width / 2;
  if (own === "near") {
    g.shadowColor = "#ffcf70";
    g.shadowBlur = 15;
    g.beginPath();
    g.arc(middle, SIDE / 2, side / 2 - 3, 0, 2 * Math.PI);
    g.fillStyle = "#ffcf70";
    // Twice: a glow has to be seen on a bright map.
    g.fill();
    g.fill();
  }
  g.shadowColor = "rgb(0 0 0 / 60%)";
  g.shadowBlur = 8;
  g.shadowOffsetY = 4;
  if (guard) paintGuard(g, guard.guard, guard.own, middle + 2, 2 - HEAD);
  g.imageSmoothingQuality = "high";
  g.drawImage(wax, middle - side / 2, (SIDE - side) / 2, side, side);
  if (text) {
    const top = SIDE - 18;
    g.beginPath();
    g.roundRect(middle - across / 2, top, across, BOARD.high, 9);
    g.fillStyle = "#201d1a";
    g.fill();
    g.shadowColor = "transparent";
    g.lineWidth = 3;
    g.strokeStyle = "#a98a55";
    g.stroke();
    g.font = BOARD.font;
    g.fillStyle = "#fff3dc";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, middle, top + BOARD.high / 2 + 2);
  }
  return g.getImageData(0, 0, canvas.width, canvas.height);
}
