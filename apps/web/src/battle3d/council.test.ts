import type { FieldView } from "@atlas/battle/field";
import { describe, expect, it } from "vitest";
import { counsel, speakerOf } from "./Council";
import { firstBattle, loadMap, roster } from "./data";
import { LocalFieldGame } from "./game";

const { context } = roster([], []);
const field = async (): Promise<FieldView> =>
  structuredClone(new LocalFieldGame(await loadMap(firstBattle.map), firstBattle, context, 7).view);

describe("the captain before the armies meet", () => {
  it("asks to wait or to go, by what the enemy does", async () => {
    const view = await field();
    expect(counsel(view, "attacker", context, { led: 0, comes: true })).toMatch(/^Ідуть на нас\./);
    expect(counsel(view, "attacker", context, { led: 0, comes: false })).toMatch(/^Стоять і чекають\./);
  });

  it("teaches something else in the next battles, and only what this army can do", async () => {
    const view = await field();
    expect(counsel(view, "attacker", context, { led: 1, comes: true })).toMatch(/^Кіннота/);
    view.squads = view.squads.filter((s) => context.troops[s.troop]?.class !== "cavalry");
    expect(counsel(view, "attacker", context, { led: 1, comes: true })).toMatch(/^Двоє на одного/);
    expect(counsel(view, "attacker", context, { led: 2, comes: true })).toContain(
      `${context.rules.command.zeal.percent}%`,
    );
    for (const s of view.squads) s.hero = null;
    expect(counsel(view, "attacker", context, { led: 2, comes: true })).toBeNull();
  });

  it("is the hero, without one the strongest squad that can speak", async () => {
    const view = await field();
    expect(speakerOf(view, "attacker", context)?.hero).not.toBeNull();
    for (const s of view.squads) s.hero = null;
    const own = view.squads.filter((s) => s.side === "attacker");
    const [dogs, archers] = own;
    for (const s of own) s.hp = 100;
    Object.assign(dogs ?? {}, { troop: "pes", hp: 9_000 });
    Object.assign(archers ?? {}, { troop: "stalker", hp: 500 });
    expect(speakerOf(view, "attacker", context)?.id).toBe(archers?.id);
    for (const s of own) s.troop = "vepr";
    expect(speakerOf(view, "attacker", context)).toBeNull();
  });
});
