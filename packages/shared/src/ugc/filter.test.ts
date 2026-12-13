import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { filterListsSchema, screenText } from "./filter";

const lists = filterListsSchema.parse(
  JSON.parse(readFileSync(new URL("../../../../content/ugc/filter.json", import.meta.url), "utf8")),
);

describe("screenText", () => {
  it("passes a clean card", () => {
    expect(screenText(["Дністровий рак", "Стереже броди Дністра від чужинців."], lists)).toEqual({
      verdict: "pass",
      reasons: [],
    });
  });

  it("rejects banned words in any case and form", () => {
    const result = screenText(["Вартовий", "Служить ПУТІНУ і нікому більше"], lists);
    expect(result.verdict).toBe("reject");
    expect(result.reasons).toContain("Політичні діячі держави-агресора");
  });

  it("matches the start of a word only", () => {
    expect(screenText(["Мисексуальний"], lists).verdict).toBe("pass");
  });

  it("sends doubtful cards to a moderator with the reason", () => {
    const result = screenText(["Козак", "Пам'ятає Хмельницького й стереже Чигирин."], lists);
    expect(result).toEqual({ verdict: "review", reasons: ["Історична постать: перевірити, чи шанобливо"] });
    expect(screenText(["Пиши мені в t.me/someone"], lists).verdict).toBe("review");
  });

  it("lets a reject win over a review", () => {
    expect(screenText(["Трамп", "порно"], lists).verdict).toBe("reject");
  });
});
