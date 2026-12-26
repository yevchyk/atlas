import type { NearbyObjectView, OutpostSite, OutpostView, StepView } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import objectsJson from "../../../../content/world/objects.json";
import { signOf, thingOf } from "../ui/art";
import { around, cardsOf, signsOf } from "./around";
import { findRules } from "./finds";
import { placeColor, placeName, placeSign } from "./places";
import { mottoHalf, REACH, way } from "./reach";
import { nextStep } from "./Steps";

const here = { lat: 50.62, lng: 26.25 };
const thing = (id: string, kind: string, dLat = 0): NearbyObjectView => ({
  id,
  kind,
  level: 2,
  lat: here.lat + dLat,
  lng: here.lng,
  distance: 0,
});
const site: OutpostSite = {
  cell: "c",
  rates: { wood: 4 },
  objects: [],
  cost: null,
  count: 0,
  limit: 3,
  radiusMeters: 300,
  problem: null,
};
const post = (id: string, ready: OutpostView["ready"], dLat = 0) =>
  ({ id, lat: here.lat + dLat, lng: here.lng, ready }) as OutpostView;
const spotted = { outposts: [], site: null, opened: new Set<string>(), emptied: new Set<string>() };

describe("places on the map", () => {
  it("every old thing from a chest is painted, and so is the diary", () => {
    for (const shelf of findRules.shelves)
      for (const find of shelf.finds) expect(thingOf(find.id), find.id).toBeTruthy();
    expect(signOf("book")).toBeTruthy();
  });

  it("one circle for everything: a chest opens in it, a mill gives a handful, the same thing further off waits", () => {
    const mill = (id: string, dLat = 0) => ({ ...thing(id, "sawmill", dLat), handful: { wood: 12 } });
    // What stands on the line belongs to the circle too.
    const [edge, over] = [(REACH + 5) / 111_195, (REACH + 25) / 111_195];
    const things = [mill("m"), thing("a", "chest", edge), thing("b", "chest", over), mill("n", over)];
    const list = around(here, null, things, []);
    expect(list.map((a) => [a.key, a.open])).toEqual([
      ["chest:a", true],
      ["place:m", true],
      ["chest:b", false],
      ["place:n", false],
    ]);
    expect(list[0]?.spot).toEqual({ id: "a", object: "chest", level: 2 });
    expect([way(REACH), way(REACH + 90)]).toEqual(["У твоєму колі", "Іти 90 м"]);
    expect([way(REACH, true), way(REACH + 90, true)]).toEqual(["У твоєму колі", "Іти 90 м, на той берег"]);
  });

  it("lays the words of the circle where no sight has its name", () => {
    const at = (north: number, east: number) => ({ lat: here.lat + north / 111_320, lng: here.lng + east / 70_700 });
    expect(mottoHalf(here, [])).toBe("low");
    expect(mottoHalf(here, [at(-REACH * 0.9, 20)])).toBe("high");
    expect(mottoHalf(here, [at(-REACH * 0.9, 20), at(REACH * 0.8, -40)])).toBeNull();
    expect(mottoHalf(here, [at(-REACH * 2, 20), at(-20, 0), at(-REACH * 0.9, REACH * 2)])).toBe("low");
  });

  it("a mill that has given its handful only tells about itself", () => {
    const mill = { ...thing("m", "sawmill"), handful: { wood: 12 } };
    const open = (emptied: string[]) => around(here, null, [mill], [], { ...spotted, emptied: new Set(emptied) })[0];
    expect(open([])).toMatchObject({ open: true, handful: { wood: 12 } });
    expect(open(["m"])).toMatchObject({ open: false, handful: null });
    expect(
      cardsOf(
        [open([])].flatMap((a) => a ?? []),
        null,
      ),
    ).toHaveLength(1);
    expect(
      cardsOf(
        [open(["m"])].flatMap((a) => a ?? []),
        null,
      ),
    ).toHaveLength(0);
  });

  it("only the nearest signs stand outside of the circle, all of them in it", () => {
    const many = (kind: string, from: number) =>
      Array.from({ length: 9 }, (_, i) => thing(`${kind}${i}`, kind, from + i * 0.0001));
    const list = around(here, null, [...many("fair", 0), ...many("lair", 0.004), ...many("chest", 0.004)], []);
    const count = (kind: string) => signsOf(list, "chest:chest8").filter((a) => a.kind === kind).length;
    expect([count("place"), count("lair"), count("chest")]).toEqual([9, 3, 4]);
  });

  it("an empty chest leaves the map at once", () => {
    const list = around(here, null, [thing("a", "chest")], [], { ...spotted, opened: new Set(["a"]) });
    expect(list).toEqual([]);
  });

  it("offers a place for an outpost only where one would bring something", () => {
    const keys = (s: OutpostSite) => around(here, null, [], [], { ...spotted, site: s }).map((a) => a.key);
    expect(keys(site)).toEqual(["site"]);
    expect(keys({ ...site, rates: {} })).toEqual([]);
    expect(keys({ ...site, problem: "Тут не можна" })).toEqual([]);
  });

  it("calls to an outpost only when there is something to take and it is near", () => {
    const outposts = [post("full", { wood: 3 }), post("empty", {}), post("far", { wood: 3 }, 0.05)];
    const open = around(here, null, [], [], { ...spotted, outposts }).filter((a) => a.open);
    expect(open.map((a) => a.key)).toEqual(["outpost:full"]);
  });

  it("every kind of the content has a name, a colour and a sign of its own", () => {
    const kinds = objectsJson.objects.map((o) => o.id).filter((id) => id !== "lair");
    expect(new Set(kinds.map(placeSign)).size).toBe(kinds.length);
    expect(new Set(kinds.map(placeColor)).size).toBe(kinds.length);
    expect(placeName("outpost")).toBe("Аванпост");
  });
});

describe("the next step", () => {
  const step = (id: string, done: boolean, claimed: boolean) => ({ id, done, claimed }) as StepView;
  it("is a reward that waits, then the first thing not done, then nothing", () => {
    const waits = [step("a", true, true), step("b", false, false), step("c", true, false)];
    expect(nextStep(waits)?.id).toBe("c");
    expect(nextStep(waits.map((s) => (s.id === "c" ? { ...s, claimed: true } : s)))?.id).toBe("b");
    expect(nextStep([step("a", true, true)])).toBeNull();
  });
});
