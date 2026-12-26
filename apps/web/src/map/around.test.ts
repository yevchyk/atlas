import type { NearbyObjectView, PublicCastleView, WildView } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { around, cardsOf, goalOf, signsOf, sourceOf } from "./around";

const here = { lat: 50.62, lng: 26.25 };
const lair = (id: string, dLat: number, level = 1): NearbyObjectView => ({
  id,
  kind: "lair",
  level,
  lat: here.lat + dLat,
  lng: here.lng,
  distance: 0,
});
const wild = {
  bands: [
    {
      cell: "far",
      at: { lat: here.lat + 0.003, lng: here.lng },
      troop: "wolf",
      name: "Вовча зграя",
      count: 8,
      until: "",
      steps: 1,
    },
    { cell: "near", at: here, troop: "kruky", name: "Круки", count: 10, until: "", steps: 0 },
  ],
  restUntil: null,
} as unknown as WildView;

describe("what is around the player", () => {
  it("shows places of power from afar on the map, and calls to them only from near", () => {
    const place = (id: string, dLat: number, more = {}) => ({
      ...{ id, name: id, region: "", about: "", metres: 400, gives: "chort-mill", taken: false, task: null },
      at: { lat: here.lat + dLat, lng: here.lng },
      ...more,
    });
    const wonders = [
      place("there", 0.003),
      place("close", 0.02),
      place("far", 1),
      place("empty", 0.001, { gives: null, taken: true }),
      place("waits", 0, { at: null }),
    ];
    const ground = { outposts: [], site: null, opened: new Set<string>(), emptied: new Set<string>(), wonders };
    const list = around(here, null, [], [], ground);
    expect(list.map((a) => [a.key, a.open])).toEqual([
      ["wonder:there", true],
      ["wonder:close", false],
      ["wonder:far", false],
    ]);
    expect(signsOf(list, null)).toHaveLength(3);
    expect(cardsOf(list, null).map((a) => a.key)).toEqual(["wonder:there", "wonder:close"]);
  });

  it("puts first what can be done on the spot, then the nearest", () => {
    const list = around(
      here,
      wild,
      [{ ...lair("a", 0.02, 3), name: "Засідка: Щуролов" }, lair("b", 0), { ...lair("c", 0), kind: "sawmill" }],
      [],
    );
    expect(list.map((a) => a.key)).toEqual(["band:near", "lair:b", "place:c", "band:far", "lair:a"]);
    expect(list.map((a) => a.open)).toEqual([true, true, false, false, false]);
    expect(list.at(-1)).toMatchObject({ title: "Засідка: Щуролов", mark: "III", href: "#/battles/lair/a" });
  });

  it("leads to the closest place that has what a house lacks", () => {
    const mill = (id: string, dLat: number, handful?: object) =>
      ({ ...lair(id, dLat), kind: "sawmill", ...(handful ? { handful } : {}) }) as NearbyObjectView;
    const chest = { ...lair("chest", 0.001), kind: "chest" } as NearbyObjectView;
    const list = around(
      here,
      null,
      [
        chest,
        lair("den", 0.0005),
        mill("empty", 0.002),
        mill("far", 0.01, { wood: 1 }),
        mill("near", 0.004, { wood: 1 }),
      ],
      [],
    );
    expect(sourceOf(["wood"], list)?.key).toBe("place:near");
    // Nobody around hands out crystals: a chest may have them, and when there is none, the loot of a lair.
    expect(sourceOf(["crystal"], list)?.key).toBe("chest:chest");
    expect(sourceOf(["crystal"], around(here, null, [lair("den", 0.0005)], []))?.key).toBe("lair:den");
    expect(sourceOf(["crystal"], [])).toBeNull();
  });

  it("knows which way to go, by the compass", () => {
    const [north, east, south] = [0.01, 0, -0.01].map((d, i) => ({
      ...lair(String(i), d),
      lng: here.lng + (d === 0 ? 0.01 : 0),
    })) as [NearbyObjectView, NearbyObjectView, NearbyObjectView];
    const ways = Object.fromEntries(around(here, null, [north, east, south], []).map((a) => [a.key, a.toward]));
    expect(ways["lair:0"]).toBeCloseTo(0, 1);
    expect(ways["lair:1"]).toBeCloseTo(Math.PI / 2, 1);
    expect(Math.abs(ways["lair:2"] ?? 0)).toBeCloseTo(Math.PI, 1);
  });

  it("shows the beast of the day from afar, by its own name", () => {
    const beast = { ...lair("z", 0.015, 4), name: "Триголовий Змій", face: "zmii", beast: true as const };
    expect(around(here, null, [beast], [])[0]).toMatchObject({
      title: "Триголовий Змій",
      mark: "Звір дня",
      picture: { card: "zmii" },
      beast: true,
      open: false,
    });
  });

  it("lays out only cards the player can do something with", () => {
    const castle = (id: string, mine: boolean): PublicCastleView => ({
      yard: [],
      id,
      name: "Вовче Гніздо",
      ownerName: "Петро",
      faction: "",
      ...here,
      distance: 10,
      mine,
    });
    const crows = { ...wild.bands?.[1], cell: "more", at: { lat: here.lat + 0.001, lng: here.lng } };
    const flocks = { ...wild, bands: [...(wild.bands ?? []), crows] } as WildView;
    const mill = { ...lair("m", 0), kind: "sawmill" };
    const list = around(here, flocks, [mill, lair("a", 0.01)], [castle("home", true), castle("foe", false)]);
    const keys = (picked: string | null = null) => cardsOf(list, picked).map((a) => a.key);
    // One flock of crows is enough, and the own castle has a button of its own.
    expect(keys().sort()).toEqual(["band:far", "band:near", "castle:foe", "lair:a"]);
    // What was touched on the map always has its card.
    expect(keys("band:more")).toContain("band:more");
    expect(keys("place:m")).toContain("place:m");
  });

  it("does not push the rest aside with a place for an outpost", () => {
    const site = { problem: null, rates: { gold: 10 } } as never;
    const list = around(here, null, [lair("near", 0), lair("a", 0.01)], [], {
      outposts: [],
      site,
      opened: new Set(),
      emptied: new Set(),
    });
    expect(list.map((a) => a.key)).toEqual(["lair:near", "site", "lair:a"]);
  });

  it("leads home, and to neighbours as a guest", () => {
    const castle = (id: string, distance: number, mine = false): PublicCastleView => ({
      yard: [],
      id,
      name: "Вовче Гніздо",
      ownerName: "Петро",
      faction: "",
      ...here,
      distance,
      mine,
    });
    const list = around(here, null, [lair("a", 0.01)], [castle("x", 9000), castle("y", 10), castle("z", 5000, true)]);
    expect(list.map((a) => [a.title, a.open, a.href])).toEqual([
      ["Вовче Гніздо", true, "#/castle/guest/y"],
      ["Лігво", false, "#/battles/lair/a"],
      ["Вовче Гніздо", true, "#/castle"],
      ["Вовче Гніздо", true, "#/castle/guest/x"],
    ]);
  });

  it("lets fighters be called from close by, whatever cell the player was last seen in", () => {
    const band = {
      ...wild.bands?.[0],
      cell: "891f8d7a49bffff",
      steps: 1,
      at: { lat: here.lat + 0.0005, lng: here.lng },
    };
    const view = { ...wild, bands: [band] } as WildView;
    expect(around(here, view, [], [])[0]?.open).toBe(true);
    expect(around({ lat: here.lat - 0.001, lng: here.lng }, view, [], [])[0]?.open).toBe(false);
  });

  it("knows where a first step is done: the closest small lair, not the closest one", () => {
    const list = around(
      here,
      wild,
      [lair("big", 0.004, 3), lair("small", 0.008), { ...lair("c", 0.002), kind: "chest" }],
      [],
    );
    expect(goalOf("lair", list)?.key).toBe("lair:small");
    expect(goalOf("chest", list)?.key).toBe("chest:c");
    expect(goalOf("wild", list)?.kind).toBe("band");
    expect(goalOf("castle", list)).toBeNull();
    expect(goalOf("outpost", list)).toBeNull();
  });
});
