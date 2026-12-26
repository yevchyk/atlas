/** The little board with the name of a sight, pixels of its picture. */
const HIGH = 46;
const AIR = 34;
/** Room for the shadow around it. */
const SHADOW = 6;
const FONT = "800 30px Alegreya, Georgia, serif";
/** Pixels of the picture in one pixel of the page, as for all pictures of the map. */
const RATIO = 2;

let pen: CanvasRenderingContext2D | null = null;
const across = (text: string): number => {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return text.length * 15 + AIR;
  pen.font = FONT;
  return Math.ceil(pen.measureText(text).width) + AIR;
};

/** How much of the page the board takes. */
export const boardSize = (text: string) => ({ wide: across(text) / RATIO, high: HIGH / RATIO });

/** Paints "Палац Потоцьких" for the map. */
export async function paintBoard(text: string): Promise<ImageData | null> {
  await document.fonts.load(FONT, "Їжак");
  const wide = across(text);
  const canvas = document.createElement("canvas");
  canvas.width = wide + 2 * SHADOW;
  canvas.height = HIGH + 2 * SHADOW;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.shadowColor = "rgb(0 0 0 / 60%)";
  g.shadowBlur = SHADOW;
  g.shadowOffsetY = 2;
  g.beginPath();
  g.roundRect(SHADOW + 1.5, SHADOW + 1.5, wide - 3, HIGH - 3, 9);
  g.fillStyle = "#201d1a";
  g.fill();
  g.shadowColor = "transparent";
  g.lineWidth = 3;
  g.strokeStyle = "#a98a55";
  g.stroke();
  g.font = FONT;
  g.fillStyle = "#fff3dc";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  return g.getImageData(0, 0, canvas.width, canvas.height);
}
