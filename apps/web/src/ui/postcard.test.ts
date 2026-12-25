import { describe, expect, it } from "vitest";
import { wrap } from "./postcard";

describe("wrap", () => {
  const wide = (line: string) => line.length;

  it("lays words into lines that fit", () => {
    expect(wrap("Ворог поліг до останнього загону", 16, wide)).toEqual(["Ворог поліг до", "останнього", "загону"]);
  });
  it("keeps a word that is too long whole, and nothing makes no line", () => {
    expect(wrap("я нісенітницями", 5, wide)).toEqual(["я", "нісенітницями"]);
    expect(wrap("  ", 5, wide)).toEqual([]);
  });
});
