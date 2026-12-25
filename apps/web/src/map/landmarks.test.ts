import { describe, expect, it } from "vitest";
import rules from "../../../../content/world/landmarks.json";
import { waxOf } from "../ui/art";
import { landmarksOf, lineOf, reached, titleOf } from "./landmarks";

const poi = (name: string, cls: string, subclass: string, lng = 26.25, lat = 50.62) => ({
  properties: { name, class: cls, subclass },
  geometry: { type: "Point", coordinates: [lng, lat] },
});

describe("sights of the city", () => {
  it("are culture with a name: nothing of the state, no nameless stones, nobody twice", () => {
    const list = landmarksOf([
      poi("Драмтеатр", "theatre", "theatre"),
      poi("Драмтеатр", "theatre", "theatre", 26.25001),
      poi("Мурал", "art_gallery", "artwork", 26.26),
      poi("", "monument", "monument"),
      poi("Міська рада", "town_hall", "townhall"),
      poi("Відділок", "police", "police"),
      poi("Частина", "military", "barracks"),
    ]);
    expect(list.map((l) => [l.name, l.kind])).toEqual([
      ["Драмтеатр", "theatre"],
      ["Мурал", "art"],
    ]);
  });

  it("give one stamp to whoever comes near", () => {
    const [theatre] = landmarksOf([poi("Драмтеатр", "theatre", "theatre")]);
    if (!theatre) throw new Error("no theatre");
    const door = { lat: 50.6202, lng: 26.25 };
    expect(reached([theatre], door, [])).toBe(theatre);
    expect(reached([theatre], { lat: 50.63, lng: 26.25 }, [])).toBeNull();
    expect(
      reached([theatre], door, [{ id: theatre.id, name: theatre.name, kind: "theatre", day: "2026-12-24" }]),
    ).toBeNull();
    const before = { id: "other", name: "Ляльковий", kind: "theatre", day: "2026-12-24" };
    expect(lineOf(theatre, []).length).toBeGreaterThan(10);
    expect(lineOf(theatre, [before])).not.toBe(lineOf(theatre, []));
  });

  it("have a seal and words for every kind, and names for those who walk a lot", () => {
    for (const k of rules.kinds) {
      for (const own of [true, false]) expect(waxOf(k.id, own), k.id).toBeTruthy();
      expect(k.lines.length).toBeGreaterThan(1);
    }
    expect(titleOf(0)).toEqual({ name: null, next: 1 });
    expect(titleOf(6)).toEqual({ name: "Місцева душа", next: 12 });
    expect(titleOf(500).next).toBeNull();
  });
});
