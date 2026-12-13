import { z } from "zod";

const ruleSchema = z.object({ stems: z.array(z.string().min(1)).min(1), reason: z.string().min(1) });

/** The local content filter's word lists: content/ugc/filter.json. */
export const filterListsSchema = z.object({
  note: z.string().optional(),
  reject: z.array(ruleSchema),
  review: z.array(ruleSchema),
});
export type FilterLists = z.infer<typeof filterListsSchema>;

export interface FilterVerdict {
  verdict: "pass" | "reject" | "review";
  /** Why, in Ukrainian, one line per matched rule. */
  reasons: string[];
}

/** Lower case, apostrophes unified, everything that is not a letter, digit or @./- becomes a space. */
export function normalizeForFilter(text: string): string {
  return ` ${text
    .toLowerCase()
    .replace(/[ʼ’`']/g, "'")
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}@./'-]+/gu, " ")} `;
}

/**
 * Word-start matching: "путін" matches "Путіна" but "секс" does not match "мисексу".
 * Stems with a space or punctuation are matched anywhere.
 */
function matches(text: string, stem: string): boolean {
  const needle = stem.toLowerCase();
  if (/[^\p{L}\p{N}]/u.test(needle)) return text.includes(needle);
  return text.includes(` ${needle}`);
}

/** The local, deterministic filter for the alpha. Real AI moderation can replace it behind the same verdict. */
export function screenText(texts: string[], lists: FilterLists): FilterVerdict {
  const text = normalizeForFilter(texts.join(" \n "));
  const hit = (rules: FilterLists["reject"]) =>
    rules.filter((rule) => rule.stems.some((stem) => matches(text, stem))).map((rule) => rule.reason);
  const rejected = hit(lists.reject);
  if (rejected.length > 0) return { verdict: "reject", reasons: rejected };
  const flagged = hit(lists.review);
  if (flagged.length > 0) return { verdict: "review", reasons: flagged };
  return { verdict: "pass", reasons: [] };
}
