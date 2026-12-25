import type { DuelScore } from "@atlas/shared";

/** The score of friendly battles, said to one of the two; nothing before the first of them. */
export function scoreInWords({ own, foe }: DuelScore): string | null {
  if (own + foe === 0) return null;
  const count = `Рахунок ${own} : ${foe}`;
  if (own === foe) return `${count}, порівну.`;
  return own > foe ? `${count} на твою користь.` : `${count}, час відігратися.`;
}
