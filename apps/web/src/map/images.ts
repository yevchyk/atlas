import type { Map as MapLibreMap } from "maplibre-gl";
import { markOf } from "./marks";
import { paintBoard } from "./nameBoard";
import { paintLand } from "./patterns";
import { sealOf } from "./SealSign";

/** Pixels of a picture in one pixel of the page. */
export const RATIO = 2;
type Maker = (rest: string) => Promise<ImageData | null>;
const makers: Record<string, Maker> = { land: paintLand, mark: markOf, seal: sealOf, board: paintBoard };

/** Pictures of the map are painted when the map first asks for them: "land|grass", "mark|place|sawmill|2", "seal|theatre|own|zona2", "board|Замок Любарта". */
export function imagesOnDemand(map: MapLibreMap): void {
  map.setMissingStyleImageResolver(async (id) => {
    const cut = id.indexOf("|");
    const maker = makers[id.slice(0, cut)];
    if (!maker || map.hasImage(id)) return;
    const image = await maker(id.slice(cut + 1)).catch(() => null);
    if (image && !map.hasImage(id)) map.addImage(id, image, { pixelRatio: RATIO });
  });
}
