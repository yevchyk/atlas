import type { FieldView } from "@atlas/battle/field";
import { describe, expect, it } from "vitest";
import { counsel } from "./Council";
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
  });
});
