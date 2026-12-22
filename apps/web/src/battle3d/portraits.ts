const portraitFiles = import.meta.glob("./art/cards/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;

/** A flock melts into a dark spot on a small card: one bird in front reads better. */
const portraitNames: Record<string, string> = { kruky: "kruky-alt" };
/** The picture of a troop on its card. */
export function portraitOf(id: string): string | null {
  const name = portraitNames[id] ?? id;
  return Object.entries(portraitFiles).find(([path]) => path.endsWith(`/${name}.webp`))?.[1] ?? null;
}
