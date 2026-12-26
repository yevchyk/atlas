import { describe, expect, it } from "vitest";
import { bossOf } from "./boss";
import { roster } from "./data";

const { troops } = roster();
const squad = (troop: string, model?: string) => ({ troop, hero: model ? { model } : null });

describe("bossOf", () => {
  it("shows the greatest beast even when somebody else leads", () => {
    expect(
      bossOf([squad("wolf"), squad("chort", "vidma"), squad("moss-sentinel"), squad("stone-giant")], troops),
    ).toEqual(squad("stone-giant"));
  });

  it("shows those the enemy is called after, whoever else is with them", () => {
    const band = [squad("moss-sentinel"), squad("gryphon"), squad("rats")];
    expect(bossOf(band, troops, "Грифони")?.troop).toBe("gryphon");
    expect(bossOf(band, troops, "Засідка")?.troop).toBe("moss-sentinel");
  });

  it("shows the leader of an ordinary band, and somebody at least where nobody leads", () => {
    expect(bossOf([squad("wolf"), squad("chort", "vidma"), squad("rats")], troops)?.hero?.model).toBe("vidma");
    expect(bossOf([squad("wolf"), squad("rats")], troops)?.troop).toBe("rats");
    expect(bossOf([], troops)).toBeUndefined();
  });
});
