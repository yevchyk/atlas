import type { Guest } from "@atlas/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sources } from "../battle3d/data";
import { presents } from "../town3d/presents";
import { canDraw } from "../town3d/scene";
import { broughtBy, newGuests, onTable, presentRules, rememberGuests, whoCame } from "./presents";
import { housesOf } from "./Visit";

const guest = (name: string, at: string, present: string | null = "loaf"): Guest => ({
  ...{ name, at, present, castle: null },
  stood: present === null ? true : null,
});

describe("guests in a yard", () => {
  const memory = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
  });
  afterEach(() => memory.clear());

  it("every present of the content can be drawn on the table", () => {
    expect(Object.keys(presents).sort()).toEqual(presentRules.presents.map((p) => p.id).sort());
  });

  it("the table holds the latest few", () => {
    const many = Array.from({ length: 9 }, (_, i) => guest(`Г${i}`, `2026-12-25T10:0${i}:00Z`, i ? "apples" : "loaf"));
    expect(onTable(many)).toEqual(["loaf", ...Array(presentRules.shown - 1).fill("apples")]);
  });

  it("whoever has come with an army leaves nothing on the table", () => {
    const [fought, brought] = [guest("Ярина", "2026-12-25T12:00:00Z", null), guest("Павло", "2026-12-25T10:00:00Z")];
    expect(onTable([fought, brought])).toEqual(["loaf"]);
    expect([fought, brought].map(broughtBy)).toEqual(["Герць: твої вистояли", "Коровай"]);
    expect(broughtBy({ ...fought, stood: false })).toBe("Герць: твоїх подолано");
  });

  it("the owner is told about every guest once", () => {
    const first = [guest("Соломія", "2026-12-25T10:00:00Z")];
    expect(newGuests(first)).toHaveLength(1);
    rememberGuests(first);
    expect(newGuests(first)).toEqual([]);
    const later = [guest("Павло", "2026-12-25T12:00:00Z"), ...first];
    expect(newGuests(later).map((g) => g.name)).toEqual(["Павло"]);
  });

  it("names stay as they are, whoever has come", () => {
    const [a, b, c] = ["Соломія", "Павло", "Ярина"].map((name, i) => guest(name, `2026-12-25T1${i}:00:00Z`));
    expect(whoCame([a as Guest])).toBe("Соломія");
    expect(whoCame([a as Guest, b as Guest, a as Guest])).toBe("Соломія, Павло");
    expect(whoCame([a as Guest, b as Guest, c as Guest])).toBe("Соломія і ще 2");
  });

  it("a guest sees the houses of the owner's nation, built or not", () => {
    const houses = housesOf({ nation: "kniazivstvo", levels: { "town-hall": 2, hrydnytsia: 1 } }, sources([]));
    expect(houses.find((h) => h.id === "town-hall")).toMatchObject({ level: 2, mark: null });
    expect(houses.find((h) => h.id === "hrydnytsia")).toMatchObject({ level: 1 });
    expect(houses.find((h) => h.id === "market")).toMatchObject({ level: 0 });
    expect(houses.some((h) => h.id === "kurin")).toBe(false);
    expect(houses.every((h) => canDraw(h.id))).toBe(true);
  });
});
