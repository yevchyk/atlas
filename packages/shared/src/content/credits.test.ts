import { describe, expect, it } from "vitest";
import { groupCredits } from "./credits";
import type { AssetEntry } from "./schemas";

const asset = (id: string, source: AssetEntry["source"], author: string, license: string): AssetEntry => ({
  id,
  path: `assets/${id}.png`,
  kind: "portrait",
  source,
  author,
  license,
  placeholder: false,
});

describe("groupCredits", () => {
  it("groups by source and counts author + license pairs", () => {
    const groups = groupCredits([
      asset("a", "wesnoth", "Kathrin Polikeit", "CC BY-SA 4.0"),
      asset("b", "wesnoth", "Kathrin Polikeit", "CC BY-SA 4.0"),
      asset("c", "wesnoth", "Other", "GPL-2.0-or-later"),
      asset("d", "game-icons", "Lorc", "CC BY 3.0"),
    ]);
    expect(groups.get("wesnoth")).toEqual([
      { author: "Kathrin Polikeit", license: "CC BY-SA 4.0", count: 2 },
      { author: "Other", license: "GPL-2.0-or-later", count: 1 },
    ]);
    expect(groups.get("game-icons")).toEqual([{ author: "Lorc", license: "CC BY 3.0", count: 1 }]);
  });

  it("returns nothing for an empty manifest", () => {
    expect(groupCredits([]).size).toBe(0);
  });
});
