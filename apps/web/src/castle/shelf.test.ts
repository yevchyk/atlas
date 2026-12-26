import { arrange, type DecorView } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { beenTo, decorRules, onwards, shelf, untold, waiting } from "./shelf";

const ids = decorRules.things.map((t) => t.id);
const view = (earned: string[], places: Array<string | null> = []): DecorView => ({
  places: Array.from({ length: decorRules.places }, (_, i) => places[i] ?? null),
  things: Object.fromEntries(ids.map((id) => [id, earned.includes(id) ? { have: 1, of: 1 } : { have: 0, of: 4 }])),
});

describe("the shelf of things", () => {
  it("begins with what can be put now, then with what is the closest", () => {
    const v = view(["star", "skull"]);
    v.things.baba = { have: 3, of: 4 };
    expect(shelf(v).slice(0, 2).sort()).toEqual(["skull", "star"]);
    expect(shelf(v)[2]).toBe("baba");
    expect(shelf(v)).toHaveLength(ids.length);
  });

  it("counts only things that wait for a place while there is one", () => {
    expect(waiting(view(["hives", "star"], ["star"]))).toEqual(["hives"]);
    expect(waiting(view(ids, ids.slice(0, decorRules.places)))).toEqual([]);
  });

  it("leads the hand to the next thing and the next empty place", () => {
    let v = view(["hives", "star", "skull"]);
    v = { ...v, places: arrange(v.places, decorRules.places, "hives", 4) };
    const next = onwards(v, "hives", 4);
    expect(next.place).toBe(5);
    expect(["star", "skull"]).toContain(next.thing);
    // From the last place on it goes round.
    expect(onwards({ ...v, places: arrange(v.places, decorRules.places, "hives", 5) }, "hives", 5).place).toBe(0);
    // Nothing waits: the hand stays where it is.
    expect(onwards(view(["hives"], ["hives"]), "hives", 0)).toEqual({ thing: "hives", place: 0 });
  });
});

describe("stamps of the city", () => {
  const view = (have: number) => ({ places: [], things: { waymark: { have, of: 10 } } });

  it("are told to the server by their number, until the signpost is earned", () => {
    expect([untold(view(0), 0), untold(view(0), 3), untold(view(3), 3), untold(view(10), 25)]).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });

  it("give the last five places to the arrows, each of them once", () => {
    const stamps = ["А", "Б", "В", "Б", "Г", "Ґ", "Д"].map((name) => ({ name }));
    expect(beenTo(stamps)).toEqual(["Д", "Ґ", "Г", "В", "Б"]);
  });
});
