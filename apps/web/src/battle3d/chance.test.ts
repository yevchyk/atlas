import type { FieldView, Squad } from "@atlas/battle/field";
import { describe, expect, it } from "vitest";
import { chanceOf, chancesOf } from "./chance";
import { firstBattle, loadMap, roster } from "./data";
import { LocalFieldGame } from "./game";

const { context } = roster([], []);

/** The first battle with everybody far apart and the leader full of mana. */
async function field(change: (own: Squad[], foes: Squad[]) => void): Promise<FieldView> {
  const game = new LocalFieldGame(await loadMap(firstBattle.map), firstBattle, context, 7);
  const view = structuredClone(game.view);
  view.phase = "fight";
  view.sides.attacker.mana = 100;
  view.sides.attacker.points = 10;
  const [own, foes] = (["attacker", "defender"] as const).map((side) => view.squads.filter((s) => s.side === side));
  own?.forEach((s, i) => {
    Object.assign(s, { x: 10_000 + i * 3_000, y: 10_000 });
  });
  foes?.forEach((s, i) => {
    Object.assign(s, { x: 2_000 + i * 9_000, y: 60_000, moving: true });
  });
  change(own as Squad[], foes as Squad[]);
  return view;
}

describe("a good moment", () => {
  it("does not come when nobody is near", async () => {
    expect(chanceOf(await field(() => undefined), "attacker", context)).toBeNull();
  });

  it("is fire on enemies who stand, away from friends", async () => {
    const stands = await field((own, [foe]) => {
      const hero = own.find((s) => s.hero) as Squad;
      Object.assign(foe as Squad, { x: hero.x, y: hero.y + 7_000, moving: false });
    });
    const chance = chanceOf(stands, "attacker", context);
    expect(chance?.order).toMatchObject({ type: "cast", spell: "fire-rain" });
    expect(chance?.text).toMatch(/^Вогняний дощ накриє \d+$/);
    // Who has cast a few spells already finds the places for them without help.
    expect(chancesOf(stands, "attacker", context, { alone: true })).toEqual([]);
    const beside = await field((own, [foe]) => {
      const hero = own.find((s) => s.hero) as Squad;
      Object.assign(foe as Squad, { x: hero.x, y: hero.y + 1_500, moving: false });
    });
    expect(chanceOf(beside, "attacker", context)?.order.type).not.toBe("cast");
  });

  it("is a ride into the side of somebody who is busy", async () => {
    let rider = "";
    const busy = await field((own, [foe]) => {
      const horse = own.find((s) => context.troops[s.troop]?.class === "cavalry") as Squad;
      const other = own.find((s) => s !== horse) as Squad;
      rider = horse.id;
      Object.assign(foe as Squad, { x: other.x, y: other.y + 400, fighting: other.id });
      Object.assign(horse, { x: other.x + 5_000, y: other.y });
    });
    expect(chanceOf(busy, "attacker", context)?.order).toMatchObject({ type: "attack", squads: [rider] });
  });
});
