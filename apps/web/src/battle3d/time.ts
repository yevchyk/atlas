/** "4:05", or "3 год 20 хв" for what is long. */
export const time = (seconds: number) => {
  const s = Math.max(0, Math.ceil(seconds));
  if (s >= 3600) return `${Math.floor(s / 3600)} год ${Math.floor((s % 3600) / 60)} хв`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
