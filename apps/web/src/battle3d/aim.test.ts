import type { FieldView, Squad } from "@atlas/battle/field";
import { describe, expect, it } from "vitest";
import { aimWords, marksOf, soon } from "./aim";
import { firstBattle, loadMap, roster } from "./data";
import { LocalFieldGame } from "./game";

const { context } = roster([], []);
const { reach } = context.rules.mana;
const size = context.rules.spells["fire-rain"]?.size ?? 0;

/** The hero in the corner, everybody else where the test puts them. */
async function field(places: Record<string, [number, number]>): Promise<{ view: FieldView; ids: string[] }> {
  const game = new LocalFieldGame(await loadMap(firstBattle.map), firstBattle, context, 7);
  const view = structuredClone(game.view);
  const own = view.squads.filter((s) => s.side === "attacker");
  const foes = view.squads.filter((s) => s.side === "defender");
  const hero = own.find((s) => s.hero) as Squad;
  const others = own.filter((s) => s !== hero);
  Object.assign(hero, { x: 1_000, y: 1_000 });
  others.forEach((s, i) => {
    const [x, y] = places[`own${i}`] ?? [1_000, 1_000];
    Object.assign(s, { x, y });
  });
  foes.forEach((s, i) => {
    const [x, y] = places[`foe${i}`] ?? [1_000 + reach * 2, 1_000];
    Object.assign(s, { x, y });
  });
  return { view, ids: foes.map((s) => s.id) };
}

describe("where a spell could fall", () => {
  it("is every enemy within reach, the largest crowd first", async () => {
    const { view, ids } = await field({ foe0: [9_000, 1_000], foe1: [9_000 + size / 2, 1_000], foe2: [1_000, 9_000] });
    const marks = marksOf(view, "attacker", context, "fire-rain");
    expect(marks.map((m) => m.squad).sort()).toEqual([...ids].sort());
    expect(marks[0]?.foes).toBeGreaterThan(marks.at(-1)?.foes ?? 0);
    expect(marks.every((m) => m.own === 0)).toBe(true);
    const far = await field({ foe0: [9_000, 1_000] });
    expect(marksOf(far.view, "attacker", context, "fire-rain").map((m) => m.squad)).toEqual([far.ids[0]]);
  });

  it("promises no more than what falls, and nothing where giants only get warm", async () => {
    const { view, ids } = await field({ foe0: [9_000, 1_000] });
    const foe = view.squads.find((s) => s.id === ids[0]) as Squad;
    const [mark] = marksOf(view, "attacker", context, "fire-rain");
    expect(mark?.fall).toBeGreaterThan(0);
    expect(mark?.fall).toBeLessThan(mark?.foes ?? 0);
    const giant = Object.values(context.troops).reduce((a, b) => (b.hp > a.hp ? b : a));
    Object.assign(foe, { troop: giant.id, hp: giant.hp * 100, maxHp: giant.hp * 100 });
    expect(marksOf(view, "attacker", context, "fire-rain")[0]).toMatchObject({ foes: 1, fall: 0 });
  });

  it("says under every squad what that very squad will lose", async () => {
    const { view, ids } = await field({ foe0: [9_000, 1_000], foe1: [9_000 + size / 2, 1_000], foe2: [1_000, 9_000] });
    const marks = marksOf(view, "attacker", context, "fire-rain");
    const words = aimWords(marks);
    const lost = (id: string) => -Number(words.get(id)?.text.replace("−", "-") ?? 0);
    const [a = "", b = "", c = ""] = ids;
    // Both in the best circle burn together; the third are giants far away from them.
    expect([a, b, c].map((id) => words.get(id)?.tone)).toEqual(["best", "best", "plain"]);
    expect(lost(a) + lost(b)).toBe(marks[0]?.fall);
    expect(words.get(c)?.text).toBe("лише обпече");
    const near = await field({ foe0: [9_000, 1_000], own0: [9_100, 1_000] });
    expect(aimWords(marksOf(near.view, "attacker", context, "fire-rain")).get(near.ids[0] ?? "")?.text).toBe(
      "свої поруч!",
    );
  });

  it("comes last where friends would burn too", async () => {
    const { view, ids } = await field({
      foe0: [9_000, 1_000],
      foe1: [9_100, 1_000],
      own0: [9_000 + size - 100, 1_000],
      foe2: [1_000, 9_000],
    });
    const marks = marksOf(view, "attacker", context, "fire-rain");
    expect(marks[0]?.squad).toBe(ids[2]);
    expect(marks.at(-1)?.own).toBeGreaterThan(0);
  });

  it("is a little ahead of those who walk, not where they were", async () => {
    const { view, ids } = await field({ foe0: [9_000, 9_000] });
    const foe = view.squads.find((s) => s.id === ids[0]) as Squad;
    Object.assign(foe, { moving: true, dir: 8 });
    const next = soon(foe, view, 1, context);
    expect(Math.hypot(next.x - foe.x, next.y - foe.y)).toBeGreaterThan(300);
    const [mark] = marksOf(view, "attacker", context, "fire-rain");
    expect(mark).toMatchObject({ squad: foe.id, at: next });
    expect(mark?.foes).toBeGreaterThan(0);
    // Nobody walks on while they fight, or through those who stand in the way.
    expect(soon({ ...foe, fighting: "x" }, view, 3, context)).toEqual({ x: foe.x, y: foe.y });
    const wall = view.squads.find((s) => s.side === "attacker" && !s.hero) as Squad;
    Object.assign(wall, { x: next.x, y: next.y });
    const short = soon(foe, view, 5, context);
    expect(Math.hypot(short.x - foe.x, short.y - foe.y)).toBeLessThanOrEqual(
      Math.hypot(next.x - foe.x, next.y - foe.y),
    );
  });

  it("is nothing for spells that hurt nobody", async () => {
    const { view } = await field({ foe0: [9_000, 1_000] });
    expect(marksOf(view, "attacker", context, "fog")).toEqual([]);
    expect(marksOf(view, "attacker", context, "regrowth")).toEqual([]);
  });
});
