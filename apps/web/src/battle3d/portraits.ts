const portraitFiles = import.meta.glob("./art/cards/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;

/** The same paintings at a size for the whole card, loaded only when a card is opened. */
const largeFiles = import.meta.glob("./art/cards-large/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;

const buildingFiles = import.meta.glob("./art/buildings/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;

const pick = (files: Record<string, string>, name: string): string | null =>
  Object.entries(files).find(([path]) => path.endsWith(`/${name}.webp`))?.[1] ?? null;

/** A flock melts into a dark spot on a small card: one bird in front reads better. */
const portraitNames: Record<string, string> = { kruky: "kruky-alt" };

/** The picture of a troop on its card. */
export const portraitOf = (id: string): string | null => pick(portraitFiles, portraitNames[id] ?? id);
export const largePortraitOf = (id: string): string | null => pick(largeFiles, portraitNames[id] ?? id);
/** The picture of a building that gives fighters. */
export const buildingOf = (id: string): string | null => pick(buildingFiles, id);
