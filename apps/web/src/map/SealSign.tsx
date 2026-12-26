import { waxOf } from "../ui/art";
import { paintGuard } from "./GuardSign";
import { readCode } from "./guards";
import { SEAL } from "./scale";

/** A wax seal: red once it is in the diary, plain while the sight waits. */
export function SealSign({ kind, own = true, size = 64 }: { kind: string; own?: boolean; size?: number }) {
  const url = waxOf(kind, own) ?? waxOf("sight", own);
  return url && <img className="wax" src={url} width={size} height={size} alt="" draggable={false} />;
}

const { side: SIDE, pennant: PENNANT, wax: wide } = SEAL;

/** The same for the map: "theatre|own", "theatre|near" that can be taken now and glows, "theatre|own|zona2" with a guard. */
export async function sealOf(name: string): Promise<ImageData | null> {
  const [kind = "", own = "", code = ""] = name.split("|");
  const guard = readCode(code);
  const url = waxOf(kind, own === "own") ?? waxOf("sight", own === "own");
  const canvas = document.createElement("canvas");
  const g = canvas.getContext("2d");
  if (!g || !url) return null;
  const wax = new Image();
  wax.src = url;
  await Promise.all([wax.decode(), guard && document.fonts.load("800 30px Alegreya", "123")]);
  canvas.width = SIDE;
  canvas.height = (guard ? PENNANT : 0) + SIDE;
  if (guard) g.translate(0, PENNANT);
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
  if (guard) paintGuard(g, guard.guard, guard.own, middle + 2, 2 - PENNANT);
  g.imageSmoothingQuality = "high";
  g.drawImage(wax, middle - side / 2, (SIDE - side) / 2, side, side);
  return g.getImageData(0, 0, canvas.width, canvas.height);
}
