import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BattleHall } from "./BattleHall";
import { roster, sources, troopList } from "./data";

describe("the hall of big battles", () => {
  it("shows the forge only to an admin", () => {
    const player = renderToStaticMarkup(createElement(BattleHall));
    expect(player).toContain("Військо");
    expect(player).not.toContain("Кузня");
    expect(renderToStaticMarkup(createElement(BattleHall, { admin: true }))).toContain("Кузня");
  });

  it("puts a fighter from the forge where the admin said", () => {
    const base = roster().recipes.kozak;
    if (!base) throw new Error("no kozak");
    const made = (id: string) => ({ recipe: { ...base, id, name: id }, base: "kozak" });
    const { dwellings, wilds } = sources([
      { ...made("own-a"), source: { kind: "building", dwelling: "kurin", perDay: 4 } },
      { ...made("own-b"), source: { kind: "map", terrain: ["water"] } },
    ]);
    const kurin = dwellings.find((d) => d.id === "kurin");
    expect(kurin?.fighters.find((f) => f.troop === "own-a")?.perWeek).toEqual([28, 42, 56]);
    expect(wilds.byTerrain.water?.[0]?.troop).toBe("own-b");
    expect(wilds.byTerrain.forest?.some((w) => w.troop === "own-b")).toBe(false);
  });

  it("lets a fighter from the forge fight with the strength of its troop", () => {
    const base = roster().recipes.mavka;
    if (!base) throw new Error("no mavka");
    const { troops } = roster([{ recipe: { ...base, id: "own-c", name: "Русалка" }, base: "strilets" }]);
    const strilets = troopList.find((t) => t.id === "strilets");
    expect(troops["own-c"]).toEqual({ ...strilets, id: "own-c", name: "Русалка", model: "own-c" });
  });
});
