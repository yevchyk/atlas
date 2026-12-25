import type { FieldSide, Squad } from "@atlas/battle/field";
import { describe, expect, it } from "vitest";
import { actOf } from "./director";

const squad = (id: string, side: FieldSide, x: number, y: number, more: Partial<Squad> = {}) =>
  ({
    id,
    side,
    x,
    y,
    hp: 100,
    maxHp: 100,
    status: "line",
    fighting: null,
    shooting: null,
    order: { kind: "none" },
    hero: null,
    ...more,
  }) as Squad;

describe("actOf", () => {
  it("waits with those who will meet first", () => {
    const squads = [
      squad("a1", "attacker", 0, 0),
      squad("a2", "attacker", 9000, 0),
      squad("b1", "defender", 9000, 6000),
    ];
    expect(actOf({ squads }, "attacker")).toMatchObject({ key: "a2|b1", hot: false });
    expect(actOf({ squads }, "defender")).toMatchObject({ key: "b1|a2" });
  });

  it("stays with the squad the player leads", () => {
    const squads = [
      squad("a1", "attacker", 0, 0),
      squad("a2", "attacker", 9000, 0),
      squad("b1", "defender", 9000, 6000),
    ];
    expect(actOf({ squads }, "attacker", new Set(["a1"]))?.key).toBe("a1|b1");
  });

  it("does not leave archers the player leads for a fight elsewhere", () => {
    const squads = [
      squad("bows", "attacker", 0, 0, { shooting: "b2" }),
      squad("riders", "attacker", 9000, 0, { fighting: "b1" }),
      squad("b1", "defender", 9000, 500, { fighting: "riders" }),
      squad("b2", "defender", 0, 4000),
      squad("b3", "defender", 0, 3000),
    ];
    expect(actOf({ squads }, "attacker", new Set(["bows"]))).toMatchObject({ key: "bows|b2", hot: false });
    expect(actOf({ squads }, "attacker")?.key).toBe("riders|b1");
  });

  it("goes to the fight and takes those who fight next to it into the picture", () => {
    const squads = [
      squad("a1", "attacker", 0, 0, { fighting: "b1" }),
      squad("b1", "defender", 0, 500, { fighting: "a1" }),
      squad("a2", "attacker", 2000, 0, { fighting: "b2", hp: 20 }),
      squad("b2", "defender", 2000, 500, { fighting: "a2", hp: 20 }),
      squad("a3", "attacker", 15000, 0, { fighting: "b3", hp: 40 }),
      squad("b3", "defender", 15000, 500, { fighting: "a3", hp: 40 }),
    ];
    const act = actOf({ squads }, "attacker");
    expect(act?.key).toBe("a1|b1");
    expect(act?.squads.map((s) => s.id)).toEqual(["a1", "b1", "a2", "b2"]);
  });

  it("does not jump between two good fights", () => {
    const fight = (hp: number) => [
      squad("a1", "attacker", 0, 0, { fighting: "b1", hp }),
      squad("b1", "defender", 0, 500, { fighting: "a1", hp }),
      squad("a2", "attacker", 15000, 0, { fighting: "b2" }),
      squad("b2", "defender", 15000, 500, { fighting: "a2" }),
    ];
    expect(actOf({ squads: fight(80) }, "attacker", new Set(), "a1|b1")?.key).toBe("a1|b1");
    expect(actOf({ squads: fight(30) }, "attacker", new Set(), "a1|b1")?.key).toBe("a2|b2");
  });

  it("has nothing to show when one side is gone", () => {
    expect(
      actOf(
        { squads: [squad("a1", "attacker", 0, 0), squad("b1", "defender", 0, 9, { status: "fleeing" })] },
        "attacker",
      ),
    ).toBeNull();
  });
});
