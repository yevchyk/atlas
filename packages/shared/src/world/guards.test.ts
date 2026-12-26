import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  type Guard,
  type GuardChange,
  guardAt,
  guardCall,
  guarded,
  guardRulesSchema,
  guardSeen,
  seededGuard,
  toldAt,
} from "./guards";
import { readSightId, sightRulesSchema, sightsOf } from "./sights";

const world = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../content/world");
const read = (file: string): unknown => JSON.parse(readFileSync(resolve(world, file), "utf8"));
const rules = guardRulesSchema.parse(read("guards.json"));
const sights = sightRulesSchema.parse(read("landmarks.json"));

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A Monday morning. */
const monday = Date.UTC(2026, 11, 21, 8);

describe("the guard of the city", () => {
  it("stands only where kinds of the map have it", () => {
    const known = new Set(sights.kinds.map((k) => k.id));
    for (const kind of rules.kinds) expect(known).toContain(kind);
    for (const kind of ["monument", "art"]) expect(rules.kinds).not.toContain(kind);
  });

  it("keeps away from grief, temples, the army and statues of people", () => {
    const allowed = (name: string, kind = "museum") => guarded({ name, kind }, rules);
    for (const name of [
      "Музей міста",
      "Літній театр",
      "Краєзнавчий музей",
      "Анатомічний музей",
      "Музей упаковки",
      "Національний музей у Львові",
      "Вежа Корнякта",
      "Музей-садиба І. П. Котляревського",
      "Золоті ворота",
      "Паровоз 9П-470",
      "Оглядовий майданчик на ратуші",
      "Бастіон Станіславівської фортеці",
    ])
      expect([name, allowed(name)]).toEqual([name, true]);
    for (const name of [
      "Музей політичних в’язнів",
      "Літературно-меморіальний музей",
      "Пам'ять єврейського народу і Холокост в Україні",
      "Військово-історичний музей",
      "Музей сучасної російсько-української війни",
      'Національний музей "Тюрма на Лонцького"',
      "Алея Героїв",
      "Музей АТО",
      "Музей Історії та Релігії",
      "Парк ракет",
      "Вічний вогонь",
      "122-мм гаубиця зразка 1938 року (М-30)",
      "Діорама «Битва за Дніпро»",
      "Музей історії та культури євреїв Буковини",
      "Музей пожежно-рятувальної справи",
      "Пожежна сирена",
      "Захисникам України",
      "Корабелам і флотоводцям Миколаєва",
      "Вертоліт Мі-2",
      "Національний музей Революції Гідності",
      "Музей підпільно-партизанського руху",
      "Найвищий прапор України",
      "Виставка робіт, виконаних особами з інвалідністю",
      "Маріїнський палац",
      "Перша трансформаторна підстанція",
    ])
      expect([name, allowed(name)]).toEqual([name, false]);
    for (const name of ["Тарасу Шевченку", "Іванові Франку", "Стецьку Ярославові", "Королю Данилові", "Лесі Українці"])
      expect([name, allowed(name, "sight")]).toEqual([name, false]);
    expect(allowed("Скорботна мати", "monument")).toBe(false);
    expect(guarded({ name: "Музей міста", kind: "museum" }, { ...rules, on: false })).toBe(false);
  });

  it("is the same for everybody all week, and somebody else's the next one", () => {
    const places = Array.from({ length: 400 }, (_, i) => `Музей ${i}|50.6${i % 10}0|26.2${i % 7}0`);
    const now = places.map((id) => seededGuard(id, monday, rules));
    expect(places.map((id) => seededGuard(id, monday + 6 * DAY, rules))).toEqual(now);
    const next = places.map((id) => seededGuard(id, monday + 7 * DAY, rules));
    expect(next.filter((g, i) => g?.nation !== now[i]?.nation).length).toBeGreaterThan(200);

    const share = (nation: string | undefined) => now.filter((g) => g?.nation === nation).length / places.length;
    expect(share(undefined)).toBeCloseTo(rules.nobody / 100, 1);
    for (const nation of ["volnytsia", "kniazivstvo", "zona"]) expect(share(nation)).toBeCloseTo(0.23, 1);
    const [least, most] = rules.seeded;
    for (const g of now) if (g) expect(g.strength >= least && g.strength <= most).toBe(true);
  });

  it("tells of a change with the news of the city, and forgets it when nobody comes back", () => {
    const id = "Театр|50.620|26.250";
    const own: Guard = { nation: "volnytsia", strength: 1 };
    const other: Guard = { nation: "zona", strength: 2 };
    const change: GuardChange = { now: own, before: other, at: monday };
    const at = (ms: number) => [guardAt(id, change, monday + ms, rules), guardSeen(id, change, monday + ms, rules)];
    const news = toldAt(monday, rules) - monday;
    expect(at(0)).toEqual([own, other]);
    expect(at(news - 1)).toEqual([own, other]);
    expect(at(news)).toEqual([own, own]);
    expect(at((rules.keepDays - 1) * DAY)).toEqual([own, own]);
    const later = rules.keepDays * DAY;
    const seeded = seededGuard(id, monday + later, rules);
    expect(at(later)).toEqual([seeded, seeded]);
    expect(guardAt(id, null, monday, rules)).toEqual(seededGuard(id, monday, rules));
    // Somebody has worn the guard down to nobody.
    expect(guardAt(id, { ...change, now: null }, monday, rules)).toBeNull();
  });

  it("does not give away the minute: changes of one part of the day are told together, and never at once", () => {
    const told = Array.from({ length: 24 * 60 }, (_, i) => toldAt(monday + i * MINUTE, rules));
    expect(new Set(told).size).toBeLessThanOrEqual(24 / rules.newsHours + 1);
    for (const [i, at] of told.entries()) {
      expect(at - (monday + i * MINUTE)).toBeGreaterThanOrEqual(rules.hideMinutes * MINUTE);
    }
  });
});

describe("sights of the map", () => {
  it("say with their id where they are", () => {
    const [theatre] = sightsOf(
      [
        {
          properties: { name: "Драмтеатр", class: "theatre" },
          geometry: { type: "Point", coordinates: [26.2501, 50.6202] },
        },
      ],
      sights,
    );
    expect(theatre).toMatchObject({ name: "Драмтеатр", kind: "theatre", at: { lat: 50.6202, lng: 26.2501 } });
    expect(readSightId(theatre?.id ?? "")).toEqual({ name: "Драмтеатр", at: { lat: 50.62, lng: 26.25 } });
    for (const id of ["", "Театр", "Театр|50.6", "Театр|a|b", "Театр|95.000|26.000", "|50.620|26.250"])
      expect(readSightId(id)).toBeNull();
  });

  it("has a word for a stranger and for its own, the same all day", () => {
    for (const kind of rules.kinds) {
      const at = { id: `Місце|50.62|26.25`, kind };
      const said = (to: "zona" | "volnytsia", now: number) =>
        guardCall(at, { nation: "zona", strength: 2 }, to, now, rules);
      expect(rules.calls[kind]?.own).toContain(said("zona", monday));
      expect(rules.calls[kind]?.foe).toContain(said("volnytsia", monday));
      expect(said("zona", monday)).toBe(said("zona", monday + 60 * MINUTE));
      const week = new Set(Array.from({ length: 14 }, (_, i) => said("volnytsia", monday + i * DAY)));
      expect(week.size).toBeGreaterThan(1);
    }
    expect(guardCall({ id: "a", kind: "art" }, { nation: "zona", strength: 1 }, "zona", monday, rules)).toBeNull();
  });
});
