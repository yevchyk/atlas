/** "14:05" of a moment the server has named. */
export const clock = (iso: string): string =>
  new Date(iso).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });

/** Distance for a walker: tens of metres, then kilometres. */
export const far = (metres: number): string =>
  metres < 1000
    ? `${Math.max(10, Math.round(metres / 10) * 10)} м`
    : `${(metres / 1000).toFixed(1).replace(".", ",")} км`;
