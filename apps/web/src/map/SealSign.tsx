import { waxOf } from "../ui/art";

/** A wax seal: red once it is in the diary, plain while the sight waits. */
export function SealSign({ kind, own = true, size = 64 }: { kind: string; own?: boolean; size?: number }) {
  const url = waxOf(kind, own) ?? waxOf("sight", own);
  return url && <img className="wax" src={url} width={size} height={size} alt="" draggable={false} />;
}

const SIDE = 116;
/** Pixels of the wax itself: a stamp of one's own is a little larger than one that waits. */
const wide = { own: 92, wait: 76 };

/** The same for the map: "theatre|own". */
export async function sealOf(name: string): Promise<ImageData | null> {
  const [kind = "", own = ""] = name.split("|");
  const url = waxOf(kind, own !== "") ?? waxOf("sight", own !== "");
  const g = Object.assign(document.createElement("canvas"), { width: SIDE, height: SIDE }).getContext("2d");
  if (!g || !url) return null;
  const wax = new Image();
  wax.src = url;
  await wax.decode();
  const side = own ? wide.own : wide.wait;
  g.shadowColor = "rgb(0 0 0 / 60%)";
  g.shadowBlur = 8;
  g.shadowOffsetY = 4;
  g.imageSmoothingQuality = "high";
  g.drawImage(wax, (SIDE - side) / 2, (SIDE - side) / 2, side, side);
  return g.getImageData(0, 0, SIDE, SIDE);
}
