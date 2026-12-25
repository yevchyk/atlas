import type { ResourceId } from "@atlas/shared";
import { ApiError } from "../api";

/** Resources as they are said after a number or after «бракує». */
export const ofGoods: Record<ResourceId, string> = {
  gold: "золота",
  wood: "дерева",
  ore: "руди",
  mercury: "ртуті",
  sulfur: "сірки",
  crystal: "кристалів",
  gems: "самоцвітів",
};

/** "1000 золота, 6 руди" */
export const amountsInWords = (amounts: Partial<Record<ResourceId, number>>): string =>
  (Object.keys(ofGoods) as ResourceId[])
    .filter((id) => (amounts[id] ?? 0) > 0)
    .map((id) => `${(amounts[id] ?? 0).toLocaleString("uk-UA")} ${ofGoods[id]}`)
    .join(", ");

/** An error the game has already put into words for the player. */
export class Told extends Error {}

/** What to tell the player when the server has said no, or has said nothing. */
export function troubleText(error: unknown): string {
  if (error instanceof Told) return error.message;
  if (!(error instanceof ApiError)) return "Немає зв'язку з сервером.";
  const missing = error.details.missing;
  if (error.code === "insufficient_resources" && missing && typeof missing === "object") {
    const words = amountsInWords(missing as Partial<Record<ResourceId, number>>);
    if (words) return `Бракує: ${words}.`;
  }
  return error.message;
}
