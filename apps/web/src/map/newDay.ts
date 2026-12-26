import { periodOf } from "@atlas/shared";
import objects from "../../../../content/world/objects.json";

const KEY = "atlas.day";

/** True once in every new period of objects for whoever has seen an earlier one: chests and lairs stand elsewhere. */
export function newDay(now = Date.now()): boolean {
  const today = periodOf(now, objects.periodHours);
  try {
    const last = Number(localStorage.getItem(KEY) ?? 0);
    if (last !== today) localStorage.setItem(KEY, String(today));
    return last > 0 && last < today;
  } catch {
    return false;
  }
}
