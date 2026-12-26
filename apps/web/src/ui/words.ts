/** "14:05" of a moment the server has named. */
export const clock = (iso: string): string =>
  new Date(iso).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });

/** Distance for a walker: tens of metres, then kilometres. */
export const far = (metres: number): string =>
  metres < 1000
    ? `${Math.max(10, Math.round(metres / 10) * 10)} м`
    : `${(metres / 1000).toFixed(1).replace(".", ",")} км`;

/** The word that goes with a number: 1 ніч, 3 ночі, 12 ночей. */
export function word(n: number, [one, few, lots]: readonly [string, string, string]): string {
  const [last, two] = [n % 10, n % 100];
  if (last === 1 && two !== 11) return one;
  return last >= 2 && last <= 4 && (two < 12 || two > 14) ? few : lots;
}

/** The number with the word after it. */
export const many = (n: number, forms: readonly [string, string, string]): string => `${n} ${word(n, forms)}`;

export const nights = (n: number): string => many(n, ["ніч", "ночі", "ночей"]);

/** The clock of a phone and that of the server never agree to the second: what takes a minute is not two. */
const SLACK_MS = 3_000;

/** How long something still takes: "готово", "12 хв", "3 год 20 хв", "2 дн". */
export function duration(ms: number): string {
  if (ms <= 0) return "готово";
  const minutes = Math.max(1, Math.ceil((ms - SLACK_MS) / 60_000));
  if (minutes < 60) return `${minutes} хв`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return minutes % 60 === 0 ? `${hours} год` : `${hours} год ${minutes % 60} хв`;
  return `${Math.round(hours / 24)} дн`;
}

/** How far off something is that nobody waits for by the minute: "за 6 днів", "за 20 год". */
export function until(ms: number): string {
  const hours = Math.max(1, Math.round(ms / 3_600_000));
  return hours < 36 ? `за ${hours} год` : `за ${many(Math.round(hours / 24), ["день", "дні", "днів"])}`;
}

/** The first letter of a line said by itself. */
export const big = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
