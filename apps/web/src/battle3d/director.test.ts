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

  it("goes with the crowd on the march, not with a lonely rider ahead of it", () => {
    const squads = [
      squad("rider", "attacker", 0, 2000),
      squad("a1", "attacker", 6000, 0),
      squad("a2", "attacker", 7000, 0),
      squad("a3", "attacker", 8000, 0),
      squad("b1", "defender", 3000, 9000),
    ];
    expect(actOf({ squads }, "attacker")?.squads[0]?.id).toBe("a1");
    // One step before the blow it is with whoever strikes.
    const close = squads.map((s) => (s.id === "rider" ? { ...s, x: 3000, y: 6500 } : s));
    expect(actOf({ squads: close }, "attacker")?.key).toBe("rider|b1");
  });

  it("does not swing between two pairs that are about as near", () => {
    const walk = (first: number, second: number) => [
      squad("a1", "attacker", 0, 0),
      squad("b1", "defender", 0, first),
      squad("a2", "attacker", 30000, 0),
      squad("b2", "defender", 30000, second),
    ];
    const last = actOf({ squads: walk(6000, 7000) }, "attacker");
    expect(last?.key).toBe("a1|b1");
    expect(actOf({ squads: walk(5800, 5000) }, "attacker", new Set(), last)?.key).toBe("a1|b1");
    expect(actOf({ squads: walk(5800, 3000) }, "attacker", new Set(), last)?.key).toBe("a2|b2");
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
    const last = actOf({ squads: fight(100) }, "attacker");
    expect(last?.key).toBe("a1|b1");
    expect(actOf({ squads: fight(80) }, "attacker", new Set(), last)?.key).toBe("a1|b1");
    expect(actOf({ squads: fight(30) }, "attacker", new Set(), last)?.key).toBe("a2|b2");
  });

  it("stays on the spot when the partners of a fight change", () => {
    const melee = (first: string, second: string) => [
      squad("a1", "attacker", 0, 0, { fighting: first, hp: 80 }),
      squad("a3", "attacker", 1500, 0, { fighting: second, hp: 70 }),
      squad("b1", "defender", 0, 500, { fighting: "a1", hp: 80, status: first === "b1" ? "line" : "fleeing" }),
      squad("b3", "defender", 1500, 500, { fighting: "a3", hp: 80 }),
      squad("a2", "attacker", 15000, 0, { fighting: "b2" }),
      squad("b2", "defender", 15000, 500, { fighting: "a2" }),
    ];
    const last = actOf({ squads: melee("b1", "b3") }, "attacker", new Set(["a1"]));
    expect(last?.key).toBe("a1|b1");
    // The first enemy has run away; the same squad goes on with the next one.
    expect(actOf({ squads: melee("b3", "b3") }, "attacker", new Set(), last)?.key).toBe("a1|b3");
    // Nobody fights there any more: only then the eye goes to the other end of the field.
    const quiet = melee("b1", "b3").filter((s) => !["b1", "b3"].includes(s.id));
    expect(actOf({ squads: quiet }, "attacker", new Set(), last)?.key).toBe("a2|b2");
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
