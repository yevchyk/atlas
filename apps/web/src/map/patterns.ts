import type { Map as MapLibreMap } from "maplibre-gl";
import cobbles from "../battle3d/art/textures/cobbles.webp?url";
import grass from "../battle3d/art/textures/grass.webp?url";
import meadow from "../battle3d/art/textures/meadow-dry.webp?url";
import { noiseField } from "../battle3d/grain";
import { tones } from "./dress";

const SIDE = 512;
/** What each kind of land is painted from: its own colour, a texture laid over it, how strong the blotches are. */
const lands: Record<string, { color: string; over: string | null; blot: number }> = {
  "land-grass": { color: tones.grass, over: grass, blot: 0.16 },
  "land-park": { color: tones.park, over: grass, blot: 0.18 },
  "land-wood": { color: tones.wood, over: grass, blot: 0.22 },
  "land-town": { color: tones.town, over: cobbles, blot: 0.12 },
  "land-ground": { color: tones.ground, over: meadow, blot: 0.16 },
  "land-water": { color: tones.water, over: null, blot: 0.12 },
};

/** Paints land patterns the moment the map asks for them; until then the plain colour under them shows. */
export function paintLands(map: MapLibreMap): void {
  map.setMissingStyleImageResolver(async (id) => {
    const land = lands[id];
    if (!land || map.hasImage(id)) return;
    const image = await paint(land.color, land.over, land.blot, id.length);
    if (image && !map.hasImage(id)) map.addImage(id, image, { pixelRatio: 2 });
  });
}

async function paint(color: string, over: string | null, blot: number, seed: number): Promise<ImageData | null> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const c = canvas.getContext("2d", { willReadFrequently: true });
  if (!c) return null;
  c.fillStyle = color;
  c.fillRect(0, 0, SIDE, SIDE);
  if (over) {
    const img = new Image();
    img.src = over;
    await img.decode();
    c.globalAlpha = 0.6;
    c.globalCompositeOperation = "luminosity";
    c.drawImage(img, 0, 0, SIDE, SIDE);
    c.globalAlpha = 0.45;
    c.globalCompositeOperation = "source-over";
    c.fillStyle = color;
    c.fillRect(0, 0, SIDE, SIDE);
    c.globalAlpha = 1;
  }
  // Wide soft stains, so that a meadow never looks poured from a bucket. The noise repeats with the picture.
  const picture = c.getImageData(0, 0, SIDE, SIDE);
  const [wide, fine] = [noiseField(seed, 4), noiseField(seed + 1, 14)];
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      const n = wide((x / SIDE) * 4, (y / SIDE) * 4) * 0.65 + fine((x / SIDE) * 14, (y / SIDE) * 14) * 0.35;
      const k = 1 + (n - 0.5) * 2 * blot;
      const i = (y * SIDE + x) * 4;
      for (let j = 0; j < 3; j++) picture.data[i + j] = Math.min(255, (picture.data[i + j] as number) * k);
    }
  }
  return picture;
}
