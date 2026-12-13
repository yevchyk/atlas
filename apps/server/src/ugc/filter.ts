import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type FilterLists, filterListsSchema, screenText } from "@atlas/shared";
import type { ScreenSubmission } from "./submissions";

const file = fileURLToPath(new URL("../../../../content/ugc/filter.json", import.meta.url));
let cached: FilterLists | undefined;

export function loadFilterLists(): FilterLists {
  cached ??= filterListsSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}

/**
 * `stub` — the local word-list filter (alpha default, no network);
 * `off` — everything goes to a moderator.
 * A real AI provider plugs in here later behind the same verdict, switched off by default.
 */
export type ContentFilterMode = "stub" | "off";

export function createContentFilter(mode: ContentFilterMode): ScreenSubmission {
  if (mode === "off") return async () => ({ verdict: "review", reasons: [] });
  const lists = loadFilterLists();
  return async (draft) => screenText([draft.name ?? "", draft.lore ?? ""], lists);
}
