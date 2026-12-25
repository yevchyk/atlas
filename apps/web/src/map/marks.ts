import { anyPortraitOf, buildingOf } from "../battle3d/portraits";
import { frameOf, placeOf } from "../ui/art";
import { placeColor, placeSign } from "./places";

/** Signs on the map: a little painted building, a face of those who wait there, a number on a seal. */
export interface Mark {
  /** Painted place from ui/art/places. */
  place: string;
  /** Whose face looks out of the ring, a troop id. */
  face?: string | undefined;
  /** What the seal says: a level, "+5". */
  seal?: string | undefined;
  tone?: "own" | "foe" | "calm";
  /** Within reach of the player, or not yet. */
  light?: "lit" | "dim";
}
/** A sign is a square of so many pixels of its picture. */
export const MARK_SIDE = 232;
const SIDE = MARK_SIDE;
const parts = ["place", "face", "seal", "tone", "light"] as const;

/** The name of a sign carries all that is on it, so equal signs are painted once. */
export const markName = (m: Mark): string => `mark|${parts.map((p) => m[p] ?? "").join("|")}`;

async function picture(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) return null;
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

const rims = { own: "#94d3df", foe: "#c2452d", calm: "#d8b878" } as const;

/** The light of the circle on the ground under a sign. */
function glow(c: CanvasRenderingContext2D): void {
  c.save();
  c.translate(SIDE / 2, SIDE - 40);
  c.scale(1, 0.36);
  const light = c.createRadialGradient(0, 0, 0, 0, 0, SIDE / 2);
  light.addColorStop(0, "rgb(255 224 150 / 95%)");
  light.addColorStop(0.55, "rgb(255 205 110 / 55%)");
  light.addColorStop(1, "rgb(255 205 110 / 0%)");
  c.fillStyle = light;
  c.fillRect(-SIDE / 2, -SIDE / 2, SIDE, SIDE);
  c.restore();
}

/** Paints one sign by its name without "mark|". */
export async function markOf(name: string): Promise<ImageData | null> {
  const [place = "", face = "", seal = "", tone = "calm", light = ""] = name.split("|");
  const [art, portrait, ring, badge] = await Promise.all([
    picture(placeOf(place)),
    picture(face ? anyPortraitOf(face) : placeOf(place) ? null : buildingOf(place)),
    picture(frameOf(tone === "foe" ? "ring-foe" : "ring")),
    picture(frameOf("badge")),
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const c = canvas.getContext("2d");
  if (!c) return null;
  if (light === "lit") glow(c);
  if (art) {
    if (light === "dim") c.filter = "saturate(0.6) brightness(0.86)";
    const k = Math.min(SIDE / art.naturalWidth, SIDE / art.naturalHeight);
    const [w, h] = [art.naturalWidth * k, art.naturalHeight * k];
    c.drawImage(art, (SIDE - w) / 2, SIDE - h, w, h);
    c.filter = "none";
  }
  // The face stands in the middle where there is no building, otherwise at its lower corner.
  const r = art ? 40 : 66;
  const [x, y] = art ? [SIDE - r - 8, SIDE - r - 16] : [SIDE / 2, SIDE / 2];
  if (portrait || !art) {
    c.save();
    c.shadowColor = "rgb(0 0 0 / 60%)";
    c.shadowBlur = 10;
    c.shadowOffsetY = 4;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = portrait ? "#1c1a18" : placeColor(place);
    c.fill();
    c.restore();
    if (!portrait) {
      // Not painted yet: a line drawing on the colour of the place.
      c.save();
      c.translate(x - 42, y - 44);
      c.scale(3.5, 3.5);
      c.strokeStyle = "#f7ecd6";
      c.lineWidth = 1.6;
      c.lineCap = c.lineJoin = "round";
      c.stroke(new Path2D(placeSign(place)));
      c.restore();
    }
    if (portrait) {
      c.save();
      c.beginPath();
      c.arc(x, y, r - 2, 0, Math.PI * 2);
      c.clip();
      const side = portrait.naturalWidth * 0.86;
      c.drawImage(
        portrait,
        (portrait.naturalWidth - side) / 2,
        portrait.naturalHeight * 0.03,
        side,
        side,
        x - r,
        y - r,
        r * 2,
        r * 2,
      );
      c.restore();
    }
    if (ring) c.drawImage(ring, x - r * 1.22, y - r * 1.22, r * 2.44, r * 2.44);
    else {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.lineWidth = 6;
      c.strokeStyle = rims[tone as keyof typeof rims] ?? rims.calm;
      c.stroke();
    }
  }
  if (seal) {
    const [sx, sy] = portrait ? [x, y + r + 2] : art ? [SIDE - 42, SIDE - 44] : [x, y + r];
    c.font = "800 30px Alegreya, Georgia, serif";
    const wide = Math.max(52, c.measureText(seal).width + 26);
    if (badge && !portrait) c.drawImage(badge, sx - 34, sy - 34, 68, 68);
    else {
      c.beginPath();
      c.roundRect(sx - wide / 2, sy - 18, wide, 36, 9);
      c.fillStyle = tone === "foe" ? "#6b1f16" : "#201d1a";
      c.fill();
      c.lineWidth = 3;
      c.strokeStyle = "#a98a55";
      c.stroke();
    }
    c.fillStyle = "#fff3dc";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(seal, sx, sy + 2);
  }
  return c.getImageData(0, 0, SIDE, SIDE);
}
