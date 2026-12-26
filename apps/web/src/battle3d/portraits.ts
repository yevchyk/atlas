const portraitFiles = import.meta.glob("./art/cards/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;

/** Those who wait for a painting show their rough 3D figure until it is there: a file in `cards` takes over by itself. */
const roughFiles = import.meta.glob("./art/cards-rough/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;

/** The same paintings at a size for the whole card, loaded only when a card is opened. */
const largeFiles = import.meta.glob("./art/cards-large/*.webp", {
  import: "default",
  query: "?url",
}) as Record<string, () => Promise<string>>;

const buildingFiles = import.meta.glob("./art/buildings/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;

const pick = <T>(files: Record<string, T>, name: string): T | null =>
  Object.entries(files).find(([path]) => path.endsWith(`/${name}.webp`))?.[1] ?? null;

/** A flock melts into a dark spot on a small card: one bird in front reads better. */
const portraitNames: Record<string, string> = { kruky: "kruky-alt" };

/** Where the eyes are on a wide cut of a card, percent of the way down: some faces fill their whole card. */
const eyes: Record<string, number> = { mavka: 27, strilets: 34, shukachka: 18 };
export const cutOf = (id: string): string | undefined => (eyes[id] ? `50% ${eyes[id]}%` : undefined);

/** The picture of a troop on its card. */
export const portraitOf = (id: string): string | null =>
  pick(portraitFiles, portraitNames[id] ?? id) ?? pick(roughFiles, id);
/** A fighter made in the forge has no painting of its own: on the map it wears a plain cossack's face. */
export const anyPortraitOf = (id: string): string | null => portraitOf(id) ?? portraitOf("kozak");
export const largePortraitOf = async (id: string): Promise<string | null> =>
  (await pick(largeFiles, portraitNames[id] ?? id)?.()) ?? null;
/** The picture of a building that gives fighters. */
export const buildingOf = (id: string): string | null => pick(buildingFiles, id);
