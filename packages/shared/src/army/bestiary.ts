/** What a player knows of one kind of fighter: those of it they have felled, and the battles won over it. */
export interface BeastNote {
  felled: number;
  won: number;
}
export type Bestiary = Record<string, BeastNote>;

const blank: BeastNote = { felled: 0, won: 0 };

/** Somebody has been met without a fight. */
export const seenBeast = (known: Bestiary, troop: string): Bestiary =>
  known[troop] ? known : { ...known, [troop]: blank };

/** After a battle: `felled` tells everybody who was there, even those of whom nobody has fallen. */
export function afterBattle(
  known: Bestiary,
  felled: Readonly<Record<string, number>>,
  won: boolean,
): { bestiary: Bestiary; firsts: string[] } {
  const bestiary = { ...known };
  const firsts: string[] = [];
  for (const [troop, n] of Object.entries(felled)) {
    const before = known[troop] ?? blank;
    if (won && before.won === 0) firsts.push(troop);
    bestiary[troop] = { felled: before.felled + n, won: before.won + (won ? 1 : 0) };
  }
  return { bestiary, firsts };
}
