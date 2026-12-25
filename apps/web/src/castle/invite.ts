/** The words that go along with a picture of my yard: whoever follows the link comes in by the gate, not by the map. */
export const inviteTo = (castle: string, { origin, pathname }: { origin: string; pathname: string }): string =>
  `Заходь у мій двір: ${origin}${pathname}#/castle/guest/${castle}`;

/** Whether somebody comes by such a link: the first screen speaks to them of the yard. */
export const isInvited = (hash: string): boolean => /^#\/castle\/guest\/./.test(hash);
