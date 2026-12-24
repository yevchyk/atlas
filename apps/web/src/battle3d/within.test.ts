import { troopWorth } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { roster } from "./data";
import { strongest, within } from "./squads";

describe("a small army", () => {
  const { troops } = roster();
  const all = strongest({ kozak: 80, strilets: 36, vershnyk: 20 }, troops);
  const worth = (squads: typeof all) =>
    squads.reduce((sum, s) => sum + troopWorth(troops[s.troop] as (typeof troops)[string], s.count), 0);

  it("is never stronger than it may be, and is as strong as whole squads allow", () => {
    const few = within(all, troops, 700);
    expect(few.length).toBeGreaterThan(0);
    expect(few.length).toBeLessThan(all.length);
    expect(worth(few)).toBeLessThanOrEqual(700);
    const left = all.filter((s) => !few.includes(s));
    for (const s of left) expect(worth([...few, s])).toBeGreaterThan(700);
  });

  it("is nobody when even one squad is too strong", () => {
    expect(within(all, troops, 10)).toEqual([]);
  });
});
