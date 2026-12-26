import { frameOf } from "./art";

interface Words {
  title: string;
  lines: readonly string[];
}

/** A picture to send to friends: a painting, a name and what was done. Drawn on the device. */
interface Painting extends Words {
  art: string;
  /** What is cut away when the painting is taller than the card: 0 keeps its top, 1 its bottom. */
  cut?: number;
  /** Words of somebody in the picture: they stand large over the title, which then tells who has said them. */
  says?: string;
  /** Round faces in a row over the words. */
  faces?: readonly string[];
  /**
   * Whose map a famous place in the picture was built from. Only such a card tells where it was: of all other places
   * it says nothing.
   */
  credit?: string;
}

/** The wax seal of a real sight on a sheet of linen, its name and a line about it. */
interface Sealed extends Words {
  seal: string;
}

export type Postcard = Painting | Sealed;

export const size = { width: 1080, height: 1350 } as const;
const serif = "Alegreya, Georgia, serif";
const sans = '"Alegreya Sans", sans-serif';
const title = (px: number) => `800 ${px}px ${serif}`;
const say = `500 46px ${sans}`;
const EDGE = 36;
const FACE = 148;

/** Words laid into lines no wider than `most`; a word that is wider by itself keeps a line of its own. */
export function wrap(text: string, most: number, wide: (line: string) => number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1);
    if (last !== undefined && wide(`${last} ${word}`) <= most) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** The same number of lines, but no lonely word in the last one. */
export function even(text: string, most: number, wide: (line: string) => number): string[] {
  let lines = wrap(text, most, wide);
  for (let narrow = most * 0.96; narrow > most / 3; narrow *= 0.96) {
    const next = wrap(text, narrow, wide);
    if (next.length > lines.length) break;
    lines = next;
  }
  return lines;
}

const picture = (url: string): Promise<HTMLImageElement> =>
  new Promise((done, fail) => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = () => fail(new Error(`No picture: ${url}`));
    image.src = url;
  });

/** The picture fills the box, its middle in the middle. */
function cover(g: CanvasRenderingContext2D, of: HTMLImageElement, x: number, y: number, w: number, h: number, cut = 0) {
  const k = Math.max(w / of.naturalWidth, h / of.naturalHeight);
  const [sw, sh] = [w / k, h / k];
  g.drawImage(of, (of.naturalWidth - sw) / 2, (of.naturalHeight - sh) * cut, sw, sh, x, y, w, h);
}

export const paint = (card: Postcard): Promise<Blob> => ("seal" in card ? paintSeal(card) : paintScene(card));

/** An empty card to draw on. */
function blank(): { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("No canvas");
  return { canvas, g };
}

/** Two threads around it all, as on the painted frames. */
function finish(canvas: HTMLCanvasElement, g: CanvasRenderingContext2D, outer: string, inner: string): Promise<Blob> {
  const { width, height } = size;
  g.shadowColor = "transparent";
  g.strokeStyle = outer;
  g.lineWidth = 5;
  g.strokeRect(EDGE / 2, EDGE / 2, width - EDGE, height - EDGE);
  g.strokeStyle = inner;
  g.lineWidth = 2;
  g.strokeRect(EDGE / 2 + 9, EDGE / 2 + 9, width - EDGE - 18, height - EDGE - 18);
  return new Promise((done, fail) =>
    canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("No picture came out"))), "image/jpeg", 0.9),
  );
}

/** Wax as large as it lies on a table, so many pixels. */
const WAX = 560;

async function paintSeal(card: Sealed): Promise<Blob> {
  const { width, height } = size;
  const linen = frameOf("tile-linen");
  const [wax, cloth] = await Promise.all([
    picture(card.seal),
    linen ? picture(linen) : null,
    document.fonts.load(title(100), "Аб"),
    document.fonts.load(say, "Аб"),
  ]);
  const { canvas, g } = blank();
  const middle = width / 2;
  const inner = width - EDGE * 5;
  g.fillStyle = "#e3d7c1";
  g.fillRect(0, 0, width, height);
  const weave = cloth && g.createPattern(cloth, "repeat");
  if (weave) {
    g.fillStyle = weave;
    g.fillRect(0, 0, width, height);
  }
  // Light falls on the seal, the corners stay in the shade.
  const shade = g.createRadialGradient(middle, 440, 220, middle, 560, height * 0.8);
  shade.addColorStop(0, "rgb(255 246 226 / 0.4)");
  shade.addColorStop(1, "rgb(88 62 34 / 0.42)");
  g.fillStyle = shade;
  g.fillRect(0, 0, width, height);

  g.save();
  g.translate(middle, 110 + WAX / 2);
  g.rotate((-7 * Math.PI) / 180);
  g.shadowColor = "rgb(33 20 10 / 0.6)";
  g.shadowBlur = 26;
  g.shadowOffsetY = 14;
  g.drawImage(wax, -WAX / 2, -WAX / 2, WAX, WAX);
  g.restore();

  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  /** Words as large as leave them in `most` lines. */
  const fit = (text: string, font: (px: number) => string, from: number, most: number) => {
    let px = from + 4;
    let lines: string[] = [];
    do {
      px -= 4;
      g.font = font(px);
      lines = even(text, inner, (t) => g.measureText(t).width);
    } while (px > 40 && lines.length > most);
    return { px, lines };
  };
  const name = fit(card.title, title, 104, 3);
  const words = fit(card.lines.join(" "), (px) => `500 ${px}px ${sans}`, 54, 3);
  const tall = name.lines.length * name.px * 1.04 + 26 + words.lines.length * words.px * 1.24;
  // Between the seal and the name of the game.
  const [from, to] = [110 + WAX + 24, height - EDGE * 2 - 66];
  let y = from + Math.max(0, (to - from - tall) / 2);
  const lay = ({ px, lines }: { px: number; lines: string[] }, font: string, ink: string, step: number) => {
    g.font = font;
    g.fillStyle = ink;
    for (const line of lines) {
      y += px * step;
      g.fillText(line, middle, y - px * 0.24);
    }
  };
  lay(name, title(name.px), "#211d19", 1.04);
  y += 26;
  lay(words, `500 ${words.px}px ${sans}`, "#3b332a", 1.24);
  g.font = title(42);
  g.fillStyle = "#8a2a1e";
  g.fillText("Атлас", middle, height - EDGE * 2 + 4);
  return finish(canvas, g, "#8a6433", "#b57a3a");
}

async function paintScene(card: Painting): Promise<Blob> {
  const { width, height } = size;
  const [art, faces] = await Promise.all([
    picture(card.art),
    Promise.all((card.faces ?? []).slice(0, 5).map(picture)),
    document.fonts.load(title(120), "Аб"),
    document.fonts.load(say, "Аб"),
  ]);
  const { canvas, g } = blank();
  const middle = width / 2;
  const inner = width - EDGE * 4;
  cover(g, art, 0, 0, width, height, card.cut);

  // From the bottom up: the name of the game, the words, the title, the faces.
  g.font = say;
  const lines = card.lines.flatMap((line) => wrap(line, inner, (t) => g.measureText(t).width));
  let px = card.says ? 64 : 132;
  do {
    px -= 4;
    g.font = title(px);
  } while (px > 48 && g.measureText(card.title).width > inner);
  // What somebody says is as large as leaves the one who says it in sight.
  let large = 92;
  let said: string[] = [];
  do {
    large -= 4;
    g.font = title(large);
    said = card.says ? even(`«${card.says}»`, inner, (t) => g.measureText(t).width) : [];
  } while (large > 52 && said.length * large > 232);
  const foot = height - EDGE * 2 + 4 - (card.credit ? 24 : 0);
  const base = foot - 62;
  const words = base - lines.length * 58;
  const name = words - 30;
  const speech = name - px - (said.length > 0 ? 22 : 0);
  const top = speech - said.length * large * 1.06 - (faces.length > 0 ? FACE + 30 : 0);

  // It grows dark just over the words: what is painted above them stays in the light.
  const dusk = g.createLinearGradient(0, top - 200, 0, height);
  dusk.addColorStop(0, "rgb(20 17 15 / 0)");
  dusk.addColorStop(200 / (height - top + 200), "rgb(20 17 15 / 0.66)");
  dusk.addColorStop(1, "rgb(20 17 15 / 0.96)");
  g.fillStyle = dusk;
  g.fillRect(0, 0, width, height);

  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.shadowColor = "rgb(0 0 0 / 0.75)";
  g.shadowBlur = 14;
  g.shadowOffsetY = 3;
  const brass = g.createLinearGradient(0, name - px * 0.72, 0, name + px * 0.1);
  brass.addColorStop(0, "#fff0c4");
  brass.addColorStop(0.55, "#eac17f");
  brass.addColorStop(1, "#b57a3a");
  g.font = title(px);
  g.fillStyle = brass;
  g.fillText(card.title, middle, name);
  g.fillStyle = "#fff3dc";
  g.font = title(large);
  for (const [i, line] of said.entries()) g.fillText(line, middle, speech - (said.length - 1 - i) * large * 1.06);
  g.font = say;
  for (const [i, line] of lines.entries()) g.fillText(line, middle, words + 58 * (i + 0.72));
  g.font = title(42);
  g.fillStyle = "#eac17f";
  g.fillText("Атлас", middle, foot);
  if (card.credit) {
    g.font = `500 24px ${sans}`;
    g.fillStyle = "rgb(255 243 220 / 0.62)";
    g.fillText(`Мапа: ${card.credit}`, middle, height - EDGE - 4, inner);
  }
  g.shadowColor = "transparent";

  const step = FACE + 26;
  faces.forEach((face, i) => {
    const x = middle + (i - (faces.length - 1) / 2) * step;
    const y = top + FACE / 2;
    g.save();
    g.beginPath();
    g.arc(x, y, FACE / 2, 0, Math.PI * 2);
    g.clip();
    cover(g, face, x - FACE / 2, y - FACE / 2, FACE, FACE, 0.12);
    g.restore();
    ring(g, x, y, FACE / 2 + 2, 9, "#211d19");
    ring(g, x, y, FACE / 2 + 2, 5, "#c99a55");
  });

  return finish(canvas, g, "#8a6433", "#eac17f");
}

function ring(g: CanvasRenderingContext2D, x: number, y: number, r: number, thick: number, color: string) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.lineWidth = thick;
  g.strokeStyle = color;
  g.stroke();
}
