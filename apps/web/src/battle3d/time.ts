/** How long something works: "6 с", "10 хв". */
export const span = (seconds: number) =>
  seconds < 60
    ? `${seconds} с`
    : seconds < 7200
      ? `${Math.round(seconds / 60)} хв`
      : `${Math.round(seconds / 3600)} год`;

/** "4:05", or "3 год 20 хв" for what is long. */
export const time = (seconds: number) => {
  const s = Math.max(0, Math.ceil(seconds));
  if (s >= 3600) return `${Math.floor(s / 3600)} год ${Math.floor((s % 3600) / 60)} хв`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
