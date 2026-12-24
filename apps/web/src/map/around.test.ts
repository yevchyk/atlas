import type { NearbyObjectView, PublicCastleView, WildView } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { around } from "./around";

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
} as unknown as WildView;

describe("what is around the player", () => {
  it("puts first what can be done on the spot, then the nearest", () => {
    const list = around(here, wild, [lair("a", 0.02, 3), lair("b", 0), { ...lair("c", 0), kind: "sawmill" }], []);
    expect(list.map((a) => a.key)).toEqual(["band:near", "lair:b", "place:c", "band:far", "lair:a"]);
    expect(list.map((a) => a.open)).toEqual([true, true, false, false, false]);
    expect(list.at(-1)).toMatchObject({ title: "Велике лігво", mark: "III", href: "#/battles/lair/a" });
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
      ["Твій замок", true, "#/battles/fort"],
      ["Петро", false, "#/battles/castle/x"],
    ]);
  });
});
