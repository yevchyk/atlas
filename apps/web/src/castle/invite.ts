/** The words that go along with a picture of my yard: whoever follows the link comes in by the gate, not by the map. */
export const inviteTo = (castle: string, { origin, pathname }: { origin: string; pathname: string }): string =>
  `Заходь у мій двір: ${origin}${pathname}#/castle/guest/${castle}`;

/** The words that go along with the picture of a won friendly battle: the return match is fought in my yard. */
export const rematchTo = (
  castle: string,
  { own, foe }: { own: number; foe: number },
  at: Parameters<typeof inviteTo>[1],
) => inviteTo(castle, at).replace(/^[^:]+/, `Рахунок ${own}:${foe}. Реванш у моєму дворі`);

/** Whether somebody comes by such a link: the first screen speaks to them of the yard. */
export const isInvited = (hash: string): boolean => /^#\/castle\/guest\/./.test(hash);
/** Whose castle the link leads to. */
export const invitedTo = (hash: string): string | null => /^#\/castle\/guest\/([\w-]+)/.exec(hash)?.[1] ?? null;
