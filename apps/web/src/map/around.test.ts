import type { NearbyObjectView, PublicCastleView, WildView } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { around, goalOf } from "./around";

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
  takeSteps: 0,
  takeMeters: 120,
} as unknown as WildView;

describe("what is around the player", () => {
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

  it("leads to the walls of the own castle and to a siege of a near one", () => {
    const castle = (id: string, distance: number, mine = false): PublicCastleView => ({
      id,
      ownerName: "Петро",
      faction: "",
      ...here,
      distance,
      mine,
    });
    const list = around(here, null, [], [castle("x", 90_000), castle("y", 10), castle("z", 5000, true)]);
    expect(list.map((a) => [a.title, a.open, a.href])).toEqual([
      ["Петро", true, "#/battles/castle/y"],
      ["Твій замок", true, "#/castle"],
      ["Петро", false, "#/battles/castle/x"],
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
    expect(around({ lat: here.lat - 0.003, lng: here.lng }, view, [], [])[0]?.open).toBe(false);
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
