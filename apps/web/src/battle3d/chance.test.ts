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
    expect(chance?.text).toMatch(/^Вогняний дощ спалить до [1-9]\d*$/);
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
    expect(chanceOf(busy, "attacker", context)).toMatchObject({
      by: rider,
      order: { type: "attack", squads: [rider] },
    });
  });

  it("is a call for help when shooters are caught hand to hand, before anything else", async () => {
    let [bow, near] = ["", ""];
    const caught = await field((own, [foe, other]) => {
      const shooters = own.find((s) => context.troops[s.troop]?.attack === "ranged") as Squad;
      const helper = own.find((s) => context.troops[s.troop]?.class === "cavalry") as Squad;
      [bow, near] = [shooters.id, helper.id];
      for (const s of own) if (s !== shooters && s !== helper) Object.assign(s, { y: 40_000 });
      Object.assign(foe as Squad, { x: shooters.x, y: shooters.y + 400, fighting: bow });
      Object.assign(helper, { x: shooters.x + 2_000, y: shooters.y });
      Object.assign(shooters, { fighting: foe?.id });
      Object.assign(other as Squad, { x: 10_000, y: 47_000, moving: false });
    });
    const [first] = chancesOf(caught, "attacker", context);
    expect(first).toMatchObject({ kind: "save", by: near, text: "До стрільців, на поміч!" });
    // Whoever is on the way there already is not called again.
    for (const s of caught.squads)
      if (s.id === near) s.chasing = first?.order.type === "attack" ? first.order.target : "";
    expect(chancesOf(caught, "attacker", context).some((c) => c.kind === "save" && c.by === near)).toBe(false);
  });

  it("is a word to those who run past their hero, and one more blow at whoever is about to run", async () => {
    let runs = "";
    const rout = await field((own) => {
      const [hero, squad] = [own.find((s) => s.hero) as Squad, own.find((s) => !s.hero) as Squad];
      runs = squad.id;
      Object.assign(squad, { x: hero.x + 1_000, y: hero.y, status: "fleeing" });
    });
    expect(chanceOf(rout, "attacker", context)).toMatchObject({ kind: "rally", by: runs });
    const shaky = await field((own, [foe]) => {
      const squad = own.find((s) => s.hero) as Squad;
      for (const s of own) if (s !== squad) s.y = 40_000;
      Object.assign(foe as Squad, { x: squad.x, y: squad.y + 400, fighting: squad.id, morale: 3_000 });
      Object.assign(squad, { fighting: foe?.id });
    });
    expect(chanceOf(shaky, "attacker", context)?.kind).toBe("press");
    for (const s of shaky.squads) s.morale = 9_000;
    expect(chanceOf(shaky, "attacker", context)).toBeNull();
    expect(chancesOf(shaky, "attacker", context, { zeal: true })[0]?.kind).toBe("zeal");
  });
});
