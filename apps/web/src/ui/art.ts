/** The game's interface as Astra has painted it: files in ui/art, found by name. */
const files = import.meta.glob("./art/{icons,places,scenes}/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;

const byName = new Map(Object.entries(files).map(([path, url]) => [path.replace(/^.*\/art\/|\.webp$/g, ""), url]));

/** A painted sign: resources, orders, places of the menu. */
export const signOf = (name: string): string | null => byName.get(`icons/${name}`) ?? null;
/** A small building or creature's den as it stands on the map; names are the ids of world objects. */
export const placeOf = (id: string): string | null => byName.get(`places/${id}`) ?? null;
/** The painting behind a whole page. */
export const sceneOf = (id: string): string | null => byName.get(`scenes/${id}`) ?? null;
