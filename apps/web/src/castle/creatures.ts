import type { Creature } from "@atlas/shared";

const files = import.meta.glob("../../../../content/creatures/*.json", {
  import: "default",
  eager: true,
}) as Record<string, Creature>;
export const creatureName = (id: string) => Object.values(files).find((c) => c.id === id)?.name ?? id;
