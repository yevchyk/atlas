import { describe, expect, it } from "vitest";
import rules from "../../../../content/world/landmarks.json";
import { waxOf } from "../ui/art";
import { declined, landmarksOf, lineOf, placeOf, rankOf, reached, titleOf } from "./landmarks";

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
      poi("Музей історії ОВС", "museum", "museum"),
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
    expect(reached([theatre], door, [])).toEqual([theatre]);
    expect(reached([theatre], { lat: 50.63, lng: 26.25 }, [])).toEqual([]);
    const own = { id: theatre.id, name: theatre.name, kind: "theatre", day: "2026-12-24" };
    expect(reached([theatre], door, [own])).toEqual([]);
    // A page of the diary knows where it was, to half a street.
    expect(placeOf(own)).toMatchObject({ name: theatre.name, at: { lat: 50.62, lng: 26.25 } });
    const before = { id: "other", name: "Ляльковий", kind: "theatre", day: "2026-12-24" };
    expect(lineOf(theatre, []).length).toBeGreaterThan(10);
    expect(lineOf(theatre, [before])).not.toBe(lineOf(theatre, []));
  });

  it("come together, the greatest first, and never in half a name", () => {
    const list = landmarksOf([
      poi("Бджілка", "art_gallery", "artwork"),
      poi("Тарасу Шевченко", "attraction", "attraction", 26.2502),
      poi("Старий замок", "castle", "castle", 26.2504),
    ]);
    const door = { lat: 50.62, lng: 26.25 };
    expect(reached(list, door, []).map((l) => l.name)).toEqual(["Старий замок", "Тарасу Шевченку", "Бджілка"]);
    // The stamp of somebody who had it before keeps its id.
    expect(list[1]?.id).toMatch(/^Тарасу Шевченко\|/);
    expect(rankOf("castle")).toBeGreaterThan(rankOf("museum"));
    expect(rankOf("museum")).toBeGreaterThan(rankOf("art"));
  });

  it("are a castle by name, not every old wall", () => {
    const list = landmarksOf([
      poi("Високий замок", "castle", "ruins"),
      poi("Житловий будинок XIX ст.", "castle", "ruins"),
      poi("Рештки Вежі мулярів", "castle", "ruins"),
      poi("Палац Потоцьких", "castle", "castle"),
    ]);
    expect(list.map((l) => l.kind)).toEqual(["castle", "ruins", "ruins", "castle"]);
    expect(rankOf("ruins")).toBeLessThan(rankOf("museum"));
  });

  it("decline a man's surname after his name and nobody else's", () => {
    for (const [on, ought] of [
      ["Тарасу Шевченко", "Тарасу Шевченку"],
      ["Тарасові Шевченко", "Тарасові Шевченку"],
      ["Пам'ятник Тарасу Григоровичу Шевченко", "Пам'ятник Тарасу Григоровичу Шевченку"],
      ["Миколі Лисенко", "Миколі Лисенку"],
      ["Марії Приймаченко", "Марії Приймаченко"],
      ["Соломія Крушельницька", "Соломія Крушельницька"],
      ["Театр Івана Франка", "Театр Івана Франка"],
      ["Музей Олександра Довженка", "Музей Олександра Довженка"],
      ["Кіностудія Довженко", "Кіностудія Довженко"],
    ] as const)
      expect(declined(on)).toBe(ought);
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
