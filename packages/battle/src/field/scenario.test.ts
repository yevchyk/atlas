import type { FieldScenario } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { visited } from "./scenario";

const scenario = {
  id: "bridges",
  name: "Two bridges",
  about: "Cossacks against the prince.",
  ground: "The enemy is beyond the river.",
  map: "bridges",
  format: "quick",
  foeShare: 100,
  player: "attacker",
  attacker: {
    name: "Вольниця",
    doctrine: "aggressive",
    squads: [{ troop: "kozak", at: { x: 100, y: 200 } }, { troop: "strilets" }],
  },
  defender: { name: "Князівство", doctrine: "defensive", squads: [{ troop: "druzhynnyk" }] },
  structures: [],
} satisfies FieldScenario;

describe("a ready battle with an army of one's own", () => {
  it("goes under the player's name and speaks of the ground only", () => {
    const told = visited(scenario, "Зона");
    expect(told.attacker.name).toBe("Зона");
    expect(told.about).toBe("The enemy is beyond the river.");
    expect(told.defender).toEqual(scenario.defender);
  });

  it("never sends the player's own nation against them", () => {
    const told = visited(scenario, "Князівство");
    expect(told.attacker.name).toBe("Князівство");
    expect(told.defender).toEqual({
      name: "Вольниця",
      // They hold the place as its people would, and stand where the line-up puts them.
      doctrine: "defensive",
      squads: [{ troop: "kozak" }, { troop: "strilets" }],
    });
  });

  it("keeps the words when there are no others", () => {
    const { ground: _, ...bare } = scenario;
    expect(visited(bare, "Зона").about).toBe("Cossacks against the prince.");
  });
});
