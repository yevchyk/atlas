import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findIn, findRulesSchema, onShelf, shelfOf } from "./finds";

const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../content/world/finds.json");
const rules = findRulesSchema.parse(JSON.parse(readFileSync(file, "utf8")));
const chests = Array.from({ length: 4000 }, (_, i) => `chest-${i}`);

describe("things in chests", () => {
  it("the same chest always holds the same", () => {
    for (const id of chests.slice(0, 50)) expect(findIn(id, 1, rules)).toEqual(findIn(id, 1, rules));
  });

  it("come as often as the content says, and always from the best chests", () => {
    const share = chests.filter((id) => findIn(id, 1, rules)).length / chests.length;
    expect(share * 100).toBeGreaterThan((rules.chance[0] ?? 0) - 4);
    expect(share * 100).toBeLessThan((rules.chance[0] ?? 0) + 4);
    expect(chests.slice(0, 200).every((id) => findIn(id, 3, rules))).toBe(true);
  });

  it("every one of them can be found, a rare one seldom", () => {
    const seen = new Map<string, number>();
    for (const id of chests) {
      const find = findIn(id, 3, rules);
      if (find) seen.set(find.id, (seen.get(find.id) ?? 0) + 1);
    }
    for (const shelf of rules.shelves) {
      for (const find of shelf.finds) expect(seen.get(find.id) ?? 0, find.id).toBeGreaterThan(0);
    }
    expect(seen.get("signet") ?? 0).toBeLessThan((seen.get("pipe") ?? 0) / 2);
  });

  it("a shelf counts different things, not how many of each", () => {
    const shelf = shelfOf("pipe", rules);
    if (!shelf) throw new Error("no shelf");
    expect(onShelf(shelf, { pipe: 5, button: 1, tile: 1 })).toBe(2);
  });
});
