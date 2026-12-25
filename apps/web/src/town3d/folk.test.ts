import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { folkSays, wordsOfFolk } from "./folk";

describe("the people of a town", () => {
  it("everybody who stands there has something to say, by day and by night, in every nation", () => {
    const town = new URL("./", import.meta.url);
    const who = new Set(
      readdirSync(town)
        .filter((f) => f.endsWith(".ts"))
        .flatMap((f) => [...readFileSync(new URL(f, town), "utf8").matchAll(/who: "([a-z]+)"/g)].map((m) => m[1])),
    );
    expect(who.size).toBeGreaterThan(12);
    for (const one of who)
      for (const nation of ["volnytsia", "kniazivstvo", "zona"] as const)
        for (const dark of [false, true]) expect(wordsOfFolk(one as string, nation, dark), one).not.toHaveLength(0);
  });

  it("the same person says something else the next time", () => {
    const first = folkSays("woman", "zona", false);
    expect(first?.name).toBe("Містянка");
    expect(folkSays("woman", "zona", false)?.line).not.toBe(first?.line);
  });

  it("the words of the night are kept for the night, those of a nation for its own", () => {
    const [day, night] = [false, true].map((dark) => wordsOfFolk("man", "zona", dark)) as [string[], string[]];
    expect(night.length).toBeGreaterThan(day.length);
    expect(wordsOfFolk("man", "volnytsia", false)).not.toEqual(day);
    expect(wordsOfFolk("nobody", "zona", false)).toEqual([]);
  });
});
