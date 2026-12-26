import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { articleOf, leadOf, type Page, sameName, storyOf } from "./story";

const at = { lat: 49.5542, lng: 25.5941 };
const page = (title: string, extract = "", lat = at.lat, lon = at.lng): Page => ({
  title,
  extract,
  coordinates: [{ lat, lon }],
});

describe("the article about a sight", () => {
  // Every one of these stands on the very same point in the Ukrainian Wikipedia.
  const poets = [
    page("Пам'ятник Тарасові Шевченку (Теребовля)"),
    page("Пам'ятник Тарасові Шевченку (Тернопіль)"),
    page("Пам'ятник Тарасові Шевченку (Чортків)"),
    page("Сквер імені Шевченка (Тернопіль)", "", 49.5522, 25.5947),
    page("Тернопільський академічний обласний драматичний театр імені Т. Г. Шевченка", "", 49.5541, 25.5948),
    page("Тернопільський годинник", "Тернопільський годинник — тристоронній годинник у місті Тернополі."),
    page("Старий замок (Тернопіль)", "Старий замок або Тернопільський замок — фортифікаційна споруда."),
  ];
  const found = (name: string, kind: string) => articleOf({ name, kind, at }, poets)?.title ?? null;

  it("is the one of this town, by its name and what it is", () => {
    expect(found("Тарасу Шевченку", "monument")).toBe("Пам'ятник Тарасові Шевченку (Тернопіль)");
    expect(found("Драматичний театр ім. Т.Г.Шевченка", "theatre")).toMatch(/драматичний театр/);
    expect(found("Тристоронній годинник", "sight")).toBe("Тернопільський годинник");
    expect(found("Тернопільський замок", "castle")).toBe("Старий замок (Тернопіль)");
  });

  it("is nobody's rather than a wrong one", () => {
    expect(found("Музей лемківської культури", "museum")).toBeNull();
    expect(found("Бджілка-трудівниця", "art")).toBeNull();
    // Just "museum" may be any of them.
    const far = page("Краєзнавчий музей (Тернопіль)", "", 49.5555);
    expect(articleOf({ name: "Музей", kind: "museum", at }, [far])).toBeNull();
    expect(articleOf({ name: "Музей", kind: "museum", at }, [page("Краєзнавчий музей (Тернопіль)")])).not.toBeNull();
  });
});

describe("an article found by its name", () => {
  it("belongs to the town and holds the same words", () => {
    const poltava = "Полтавський художній музей (галерея мистецтв) імені Миколи Ярошенка";
    expect(sameName(poltava, "Полтавський художній музей", "Полтава")).toBe(true);
    expect(sameName(poltava, "Ярошенко Микола Олександрович", "Полтава")).toBe(false);
    const prison = "Тернопільський історико-меморіальний музей політичних в'язнів";
    expect(sameName("Музей політичних в’язнів", prison, "Тернопіль")).toBe(true);
    expect(sameName("Музей політичних в’язнів", "Всеукраїнське товариство політичних в'язнів", "Тернопіль")).toBe(
      false,
    );
    expect(sameName("Історичний музей", "Львівський національний історичний музей", "Львів")).toBe(true);
    expect(sameName("Історичний музей", "Історичний музей", "Львів")).toBe(false);
  });
});

describe("the words of a story", () => {
  it("say what it is, then when and whose, without brackets, registers and headings", () => {
    const text = [
      "Стари́й за́мок (пол. Stary zamek) — споруда в місті Тернополі. Пам'ятка, охоронний номер 1711. Розташований на вул. Замковій, 12.",
      "Зведений у 1540—1548 роках гетьманом Я. Тарновським для захисту краю.",
      "",
      "== Історія ==",
      "Перший запис у літописі пов'язаний із дозволом коро...",
    ].join("\n");
    expect(leadOf(text)).toBe(
      "Старий замок — споруда в місті Тернополі. Зведений у 1540—1548 роках гетьманом Я. Тарновським для захисту краю.",
    );
  });

  it("do not say that a monument to a poet is a monument to a poet", () => {
    const start = "Пам'ятник Данилові Галицькому — пам'ятник князеві Данилові Галицькому в місті Тернополі.";
    const more = "Він виготовлений з карбованої міді і стоїть на п'єдесталі-скелі з гранітних плит.";
    expect(leadOf(`${start} Пам'ятник розташований на майдані Волі. ${more}`)).toBe(more);
    expect(leadOf(start)).toBe(start);
  });

  it("leave out what the editors write to one another", () => {
    const text =
      "Перший театр міста[1] відкрито 1810 року[джерело?]. Другий [джерело не вказане 120 днів] збудували 1887 року.";
    expect(leadOf(text)).toBe("Перший театр міста відкрито 1810 року. Другий збудували 1887 року.");
  });

  it("fit on a page of the diary", () => {
    const long = `${"Дуже довге речення про старе місто над рікою, ".repeat(20)}кінець.`;
    expect(leadOf(long, 200).length).toBeLessThan(210);
    expect(leadOf(long, 200)).toMatch(/…$/);
    expect(leadOf("")).toBe("");
  });
});

describe("the book of the city", () => {
  const shelf = new Map<string, string>();
  beforeEach(() => {
    shelf.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => shelf.get(k) ?? null,
      setItem: (k: string, v: string) => void shelf.set(k, v),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const place = { id: "Замок|49.554|25.594", name: "Старий замок", kind: "castle", at };
  const answer = (body: unknown) => ({ ok: true, json: async () => body });
  const castle = {
    ...page("Старий замок (Тернопіль)", `Старий замок — ${"дуже стара споруда, ".repeat(12)}стоїть і досі.`),
    fullurl: "https://uk.wikipedia.org/wiki/x",
  };

  it("is asked once for a sight, by the phone itself and without a trace of the game", async () => {
    const fetch = vi.fn(async (_url: string, _how?: RequestInit) => answer({ query: { pages: { 1: castle } } }));
    vi.stubGlobal("fetch", fetch);
    const story = await storyOf(place);
    expect(story).toMatchObject({ title: "Старий замок (Тернопіль)", url: "https://uk.wikipedia.org/wiki/x" });
    expect(await storyOf(place)).toEqual(story);
    // A tale kept since an earlier day is cleaned when it is read.
    shelf.set("atlas.stories", JSON.stringify([[place.id, { ...story, text: "Стара вежа[джерело?] міста." }]]));
    expect((await storyOf(place))?.text).toBe("Стара вежа міста.");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, how] = fetch.mock.calls[0] ?? [];
    expect(url).toMatch(/^https:\/\/uk\.wikipedia\.org\/w\/api\.php\?/);
    expect(how).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
  });

  it("remembers that nobody has written, but not that the library was closed", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async () => answer({ error: { code: "too-busy" } }));
    const shut = storyOf(place).catch((e: Error) => e.message);
    await vi.runAllTimersAsync();
    expect(await shut).toBe("wikipedia is busy");
    expect(shelf.size).toBe(0);
    vi.stubGlobal("fetch", async () => answer({ batchcomplete: "" }));
    expect(await storyOf(place)).toBeNull();
    expect(shelf.size).toBe(1);
  });
});
