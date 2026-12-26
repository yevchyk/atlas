import { describe, expect, it } from "vitest";
import { even, wrap } from "./postcard";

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

describe("even", () => {
  const wide = (line: string) => line.length;
  it("leaves no lonely word in the last line", () => {
    expect(wrap("Хліб у печі, діти на призьбі. Живемо.", 30, wide)).toEqual([
      "Хліб у печі, діти на призьбі.",
      "Живемо.",
    ]);
    expect(even("Хліб у печі, діти на призьбі. Живемо.", 30, wide)).toEqual([
      "Хліб у печі, діти",
      "на призьбі. Живемо.",
    ]);
  });
  it("adds no line, and one line stays one", () => {
    expect(even("Заходь, борщ на столі!", 30, wide)).toEqual(["Заходь, борщ на столі!"]);
    expect(even("Тихо. Аж чути, як росте трава.", 16, wide)).toHaveLength(2);
  });
});
