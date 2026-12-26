/** The game's interface as Astra has painted it: files in ui/art, found by name. */
const files = import.meta.glob("./art/{board,decor,fields,finds,frames,icons,places,scenes,seals}/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;

const byName = new Map(Object.entries(files).map(([path, url]) => [path.replace(/^.*\/art\/|\.webp$/g, ""), url]));

/** A frame drawn whole, not stretched: rings, seals. The stretching ones live in css. */
export const frameOf = (name: string): string | null => byName.get(`frames/${name}`) ?? null;
/** A painted sign: resources, orders, places of the menu. */
export const signOf = (name: string): string | null => byName.get(`icons/${name}`) ?? null;
/** A small building or creature's den as it stands on the map; names are the ids of world objects. */
export const placeOf = (id: string): string | null =>
  byName.get(`places/${id}`) ?? (id === "outpost" ? signOf("fort-tower") : null);
/** A thing of the green, by its id; `postcard` is the picture on the key. */
export const decorOf = (id: string): string | null => byName.get(`decor/${id}`) ?? null;
/** An old thing from a chest, by the id of a find. */
export const thingOf = (id: string): string | null => byName.get(`finds/${id}`) ?? null;
/** Pressed wax by the kind of a sight: red once it is in the diary, plain while the sight waits. */
export const waxOf = (kind: string, own: boolean): string | null =>
  byName.get(`seals/${kind === "ruins" ? "castle" : kind}${own ? "" : "-wait"}`) ?? null;
/** A piece on the plan of a fort, seen from above. */
export const boardOf = (name: string): string | null => byName.get(`board/${name}`) ?? null;
/** The paintings behind whole pages. Named here, so that a page cannot ask for one that is not there. */
export const scenes = [
  "camp",
  "castle",
  "defeat",
  "forge",
  "lair",
  "market",
  "nation-kniazivstvo",
  "nation-volnytsia",
  "nation-zona",
  "siege",
  "table",
  "victory-kniazivstvo",
  "victory-volnytsia",
  "victory-zona",
  "welcome",
] as const;
export type Scene = (typeof scenes)[number];
export const sceneOf = (id: Scene): string | null => byName.get(`scenes/${id}`) ?? null;
/** The ground of a ready battle, for its card; names are the ids of scenarios. */
export const fieldOf = (id: string): string | null => byName.get(`fields/${id}`) ?? null;
