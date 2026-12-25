import { useState } from "react";

export type Hour = "morning" | "day" | "evening" | "night";
export const hours: readonly Hour[] = ["morning", "day", "evening", "night"];

/** The hour of the town follows the clock on the wall. */
export function hourOf(date: Date): Hour {
  const h = date.getHours() + date.getMinutes() / 60;
  if (h >= 5.5 && h < 9.5) return "morning";
  if (h >= 9.5 && h < 16) return "day";
  if (h >= 16 && h < 19.5) return "evening";
  return "night";
}

const key = "atlas.town.hour";

/** The hour the player wants over their town; null: as it is outside. The choice stays on the device. */
export function useHour(): [Hour | null, (hour: Hour | null) => void] {
  const [hour, setHour] = useState<Hour | null>(() => {
    try {
      const old = localStorage.getItem(key);
      return hours.find((h) => h === old) ?? null;
    } catch {
      return null;
    }
  });
  return [
    hour,
    (next) => {
      setHour(next);
      try {
        if (next) localStorage.setItem(key, next);
        else localStorage.removeItem(key);
      } catch {
        // A private window asks again the next time.
      }
    },
  ];
}
