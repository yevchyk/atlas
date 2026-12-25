import type { NearbyObjectView, OutpostSite, OutpostView, StepView } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import objectsJson from "../../../../content/world/objects.json";
import { signOf, thingOf } from "../ui/art";
import { around } from "./around";
import { findRules } from "./finds";
import { placeColor, placeName, placeSign } from "./places";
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
const spotted = { outposts: [], site: null, opened: new Set<string>() };

describe("places on the map", () => {
  it("every old thing from a chest is painted, and so is the diary", () => {
    for (const shelf of findRules.shelves)
      for (const find of shelf.finds) expect(thingOf(find.id), find.id).toBeTruthy();
    expect(signOf("book")).toBeTruthy();
  });

  it("a chest opens from near by, a mill only tells about itself", () => {
    const list = around(here, null, [thing("m", "sawmill"), thing("a", "chest"), thing("b", "chest", 0.02)], []);
    expect(list.map((a) => [a.key, a.open])).toEqual([
      ["chest:a", true],
      ["place:m", false],
      ["chest:b", false],
    ]);
    expect(list[0]?.spot).toEqual({ id: "a", object: "chest", level: 2 });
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
