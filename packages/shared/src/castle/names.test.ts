import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { castleName, castleNamesSchema, givenCastleName, readCastleName } from "./names";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const names = castleNamesSchema.parse(JSON.parse(readFileSync(resolve(root, "content/castle/names.json"), "utf8")));

describe("names of castles", () => {
  it("every pair of words makes a name that can be read back, and none looks like another", () => {
    const all = names.first.flatMap((_, a) => names.second.map((_, b) => [a, b] as const));
    for (const [a, b] of all) expect(readCastleName(names, castleName(names, a, b))).toEqual([a, b]);
    expect(new Set(all.map(([a, b]) => castleName(names, a, b))).size).toBe(all.length);
  });

  it("the first word agrees with the second", () => {
    const of = (one: string, two: string) =>
      castleName(
        names,
        names.first.findIndex((f) => f[0] === one),
        names.second.findIndex((s) => s.word === two),
      );
    expect(of("Вовчий", "Гніздо")).toBe("Вовче Гніздо");
    expect(of("Вовчий", "Гора")).toBe("Вовча Гора");
    expect(of("Вовчий", "Яр")).toBe("Вовчий Яр");
  });

  it("nothing else is a name", () => {
    for (const no of ["", "Вовче", "Вовчий Гніздо", "Вовче Гніздо Моє", "Погане Слово", "Вовче  Гніздо"])
      expect(readCastleName(names, no), no).toBeNull();
  });

  it("a castle nobody has named has a name as well, always the same one", () => {
    const one = givenCastleName(names, "82f015ec-184f-413f-bdc1-78818fc0c74a");
    expect(readCastleName(names, one)).not.toBeNull();
    expect(givenCastleName(names, "82f015ec-184f-413f-bdc1-78818fc0c74a")).toBe(one);
  });
});
