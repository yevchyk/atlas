import { distanceMeters, type LatLng } from "@atlas/shared";

/**
 * What a seal can tell of its place: the first lines of an article of the Ukrainian Wikipedia. The phone asks for it
 * itself, when a seal is touched; the server of the game never learns which one it was.
 */
export interface Story {
  /** Name of the article. */
  title: string;
  text: string;
  url: string;
}

/** An article around the sight, as Wikipedia answers. */
export interface Page {
  pageid?: number;
  /** The closest one has the smallest. */
  index?: number;
  title: string;
  extract?: string;
  fullurl?: string;
  coordinates?: ReadonlyArray<{ lat: number; lon: number }>;
}

export interface Place {
  name: string;
  kind: string;
  at: LatLng;
}

const plain = (s: string) => s.replace(/\u0301/g, "").replace(/['\u2019\u02bc`]/g, "");
/** Words that say nothing about which place it is. */
const idle = new Set(["імені", "імен", "для", "при", "біля", "міст", "міськ", "держа", "націо", "облас"]);
/** Beginnings of words: enough to know a word again whatever its ending is. */
const stems = (s: string): string[] => [
  ...new Set(
    (
      plain(s)
        .toLowerCase()
        .match(/[а-яіїєґ]{3,}/g) ?? []
    )
      .map((w) => w.slice(0, 5))
      .filter((w) => !idle.has(w)),
  ),
];
/** Words too common to know a place by them alone. */
const common = new Set(["музей", "театр", "памят", "замок", "фонта", "скуль", "палац", "галер", "мурал", "погру"]);
const signs: Partial<Record<string, RegExp>> = {
  monument: /^(памятн|монумент|меморіал|погруддя|бюст)/i,
  theatre: /театр|філармон|опер/i,
  museum: /музе|галере/i,
  castle: /замок|замк|фортец|палац|форт|твердин/i,
  ruins: /руїн|решт|веж|мур|замок|замк|фортец|палац|форт|садиб|церкв|монастир/i,
};

/** A story of so many letters is long enough. */
const SHORT = 170;

/** How far from the seal an article may lie, metres: the city keeps its places on the map, people write by memory. */
export const AROUND = 300;

const cityOf = (p: Page) => /\(([^)]+)\)\s*$/.exec(p.title)?.[1];

/** The article about this very place, or nobody: a strange story is worse than none. */
export function articleOf(place: Place, pages: readonly Page[]): Page | null {
  const words = stems(place.name);
  if (words.length === 0) return null;
  // Articles of one city have its name in brackets: that is how two poets in two towns are told apart.
  const cities = new Map<string, number>();
  for (const p of pages) {
    const city = cityOf(p);
    if (city) cities.set(city, (cities.get(city) ?? 0) + 1);
  }
  let best: { page: Page; score: number } | null = null;
  for (const page of pages) {
    const title = stems(page.title);
    const lead = stems((page.extract ?? "").slice(0, 200));
    const named = words.filter((w) => title.includes(w)).length;
    if (named === 0) continue;
    const told = named + 0.5 * words.filter((w) => !title.includes(w) && lead.includes(w)).length;
    const [spot] = page.coordinates ?? [];
    const away = spot ? distanceMeters(place.at, { lat: spot.lat, lng: spot.lon }) : AROUND;
    // "Музей" is no name: then only the one on the very spot will do.
    if (words.every((w) => common.has(w)) && away > 70) continue;
    const known = told / words.length;
    if (known < 0.6) continue;
    const sign = signs[place.kind];
    const city = cityOf(page);
    const score =
      known +
      0.2 * (named / title.length) +
      (sign ? (sign.test(plain(page.title)) ? 0.15 : -0.15) : 0) +
      (city ? (0.2 * (cities.get(city) ?? 0)) / pages.length : 0) -
      (0.1 * away) / AROUND;
    if (!best || score > best.score) best = { page, score };
  }
  return best?.page ?? null;
}

/** A dot after these ends no sentence. */
const short =
  /(^|[\s(«"])(\p{Lu}|вул|просп|пл|бул|ім|св|див|рр?|ст|тис|млн|обл|м|с|н|е|о|б|т|зв|нар|бл|напр|архіт|худ)\.$/u;
/** Numbers of registers and addresses tell nothing to somebody who stands in front of the door. */
const dull =
  /охоронн\S* номер|місцевого значення|національного значення|за адресою|розташован\S* (на|по|у сквері) |^(Розташован|Міститься|Знаходиться|Адреса)|^Пам['’ʼ]ятник (розташован|встановлен\S* (на|у|в) )/i;

const sentencesOf = (line: string): string[] => {
  const out: string[] = [];
  for (const part of line.split(/(?<=[.!?…])\s+(?=[«"„\p{Lu}\d])/u)) {
    const last = out.at(-1);
    if (last !== undefined && short.test(last)) out[out.length - 1] = `${last} ${part}`;
    else out.push(part);
  }
  return out;
};

/** Notes of the editors to one another, such as "[source?]" and numbers of footnotes, are not a part of the tale. */
const clean = (text: string): string =>
  text
    .replace(/\s*\[[^[\]\n]{0,60}\]/g, "")
    .replace(/ ([,.;:!?])/g, "$1")
    .replace(/ {2,}/g, " ");

/** What the beginning of an article tells, as much as fits on a page of the diary: what it is, then when and whose. */
export function leadOf(extract: string, most = 360): string {
  const lines = clean(extract)
    .replace(/\u0301/g, "")
    // Crumbs of the kitchen: a broken template at the very beginning.
    .replace(/^(Шаблон:[^:]+: невідомі параметри: \S+?(?=Шаблон:|\s|$))+/u, "")
    // Wikipedia cuts long texts in the middle of a word.
    .replace(/[^.!?\n]*(\.\.\.|…)\s*$/, "")
    .split("\n")
    .map((line) =>
      line
        // Other names, dates and sounds in brackets are for scholars.
        .replace(/\s*\([^()]*(\([^()]*\)[^()]*)*\)/g, "")
        .replace(/\s+/g, " ")
        .replace(/ ([,.;:])/g, "$1")
        .trim(),
    )
    // Neither headings nor items of a list.
    .filter((line) => /[.!?]$/.test(line) && !line.startsWith("="));
  const [first = "", ...rest] = lines.flatMap(sentencesOf);
  const join = (start: string) =>
    rest.reduce((all, next) => {
      if (dull.test(next) || all.length + next.length > most) return all;
      return all ? `${all} ${next}` : next;
    }, start);
  // "The monument to a poet is a monument to a poet": the seal has said it already.
  const more = /^Пам['’ʼ]ятник/.test(first) && !/\d{4}/.test(first) ? join("") : "";
  const out = more.length > 60 ? more : join(first);
  if (out.length <= most * 1.2) return out;
  return `${out.slice(0, most).replace(/[\s,;:(–—-]+\S*$/, "")}…`;
}

const wikipedia = "https://uk.wikipedia.org/w/api.php";

async function read(what: Record<string, string>): Promise<Page[]> {
  const ask = new URLSearchParams({
    ...{ action: "query", format: "json", origin: "*", maxage: "86400", smaxage: "86400" },
    ...{ prop: "extracts", explaintext: "1", ...what },
  });
  const response = await fetch(`${wikipedia}?${ask}`, { credentials: "omit", referrerPolicy: "no-referrer" });
  const body = (await response.json()) as { error?: unknown; query?: { pages?: Record<string, Page> } };
  if (!response.ok || body.error) throw new Error("wikipedia is busy");
  return Object.values(body.query?.pages ?? {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
}
/** The library is often busy for a moment: it is asked twice. */
const ask = (what: Record<string, string>): Promise<Page[]> =>
  read(what).catch(async () => {
    await new Promise((r) => setTimeout(r, 1500));
    return read(what);
  });

/** Articles around a place, the closest first. */
const pagesAt = ({ lat, lng }: LatLng): Promise<Page[]> =>
  ask({
    ...{ generator: "geosearch", ggscoord: `${lat.toFixed(4)}|${lng.toFixed(4)}` },
    ...{ ggsradius: String(AROUND), ggslimit: "20" },
    ...{ prop: "extracts|info|coordinates", inprop: "url", colimit: "20", exintro: "1", exchars: "600", exlimit: "20" },
  });

/** The words for the page of the diary. An article with a line of a beginning is read a little further. */
async function wordsOf(page: Page): Promise<string> {
  const lead = leadOf(page.extract ?? "");
  if (lead.length > SHORT || page.pageid === undefined) return lead;
  const [whole] = await ask({ pageids: String(page.pageid), exchars: "1200" }).catch(() => []);
  const more = leadOf(whole?.extract ?? "");
  return more.length > lead.length ? more : lead;
}

const key = "atlas.stories";
/** As many as the phone remembers: a page of the diary opens without the net too. */
const KEPT = 120;
type Kept = Array<[id: string, story: Story | null]>;
const kept = (): Kept => {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(all) ? (all as Kept) : [];
  } catch {
    return [];
  }
};

/** The town around: articles of one town have its name in brackets. */
function townOf(around: readonly Page[]): string | null {
  const names = around.map(cityOf).filter((name) => name !== undefined);
  const times = (name: string) => names.filter((n) => n === name).length;
  return names.sort((a, b) => times(b) - times(a))[0] ?? null;
}

/** An article found by words is the right one when one name holds the other and the town is in one of them. */
export function sameName(name: string, title: string, town: string): boolean {
  const [ours, theirs, city] = [stems(name), stems(title), stems(town)];
  const within = (few: string[], all: string[]) => few.length > 1 && few.every((w) => all.includes(w));
  if (!within(ours, theirs) && !within(theirs, ours)) return false;
  return city.some((w) => ours.includes(w) || theirs.includes(w));
}

/** Half of the museums are not on the map of Wikipedia: then the sight is looked for by its name and the town. */
async function byName(place: Place, around: readonly Page[]): Promise<Page | null> {
  const town = townOf(around);
  if (!town || stems(place.name).length < 2) return null;
  const known = stems(place.name).some((w) => stems(town).includes(w));
  const pages = await ask({
    ...{ generator: "search", gsrsearch: known ? place.name : `${place.name} ${town}`, gsrlimit: "5" },
    ...{ prop: "extracts|info", inprop: "url", exintro: "1", exchars: "600", exlimit: "5" },
  });
  return pages.find((p) => sameName(place.name, p.title, town)) ?? null;
}

/** The story of a sight. `null`: nobody has written about it. Throws when there is nobody to ask now. */
export async function storyOf(place: Place & { id: string }): Promise<Story | null> {
  const known = kept().find(([id]) => id === place.id);
  // Tales that the phone has kept from earlier days may still have the notes in them.
  if (known) return known[1] && { ...known[1], text: clean(known[1].text) };
  const around = await pagesAt(place.at);
  const page = articleOf(place, around) ?? (await byName(place, around));
  const text = page ? await wordsOf(page) : "";
  const story = page && text.length > 20 ? { title: page.title, text, url: page.fullurl ?? "" } : null;
  try {
    localStorage.setItem(key, JSON.stringify([...kept(), [place.id, story]].slice(-KEPT)));
  } catch {
    // A private window asks every time.
  }
  return story;
}
