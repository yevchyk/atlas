import { describe, expect, it } from "vitest";
import { ApiError } from "../api";
import { troubleText } from "./trouble";

describe("what the player is told when something goes wrong", () => {
  it("names what is missing", () => {
    const error = new ApiError(409, "insufficient_resources", "Не вистачає ресурсів.", {
      missing: { ore: 2, gold: 800 },
    });
    expect(troubleText(error)).toBe("Бракує: 800 золота, 2 руди.");
    const one = new ApiError(409, "insufficient_resources", "", { missing: { crystal: 1, gems: 5 } });
    expect(troubleText(one)).toBe("Бракує: 1 кристал, 5 самоцвітів.");
  });
  it("keeps the words of the server, and has its own when the server is silent", () => {
    expect(troubleText(new ApiError(403, "too_far", "Підійди ближче."))).toBe("Підійди ближче.");
    expect(troubleText(new TypeError("Failed to fetch"))).toBe("Немає зв'язку з сервером.");
  });
});
