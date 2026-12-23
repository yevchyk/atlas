import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { currentSeason, type SeasonsConfig, seasonPhase, seasonsConfigSchema } from "./seasons";

const t = (iso: string) => Date.parse(iso);
const config: SeasonsConfig = {
  votesPerPlayer: 3,
  minPlayerLevel: 2,
  seasons: [
    {
      id: "a",
      name: "A",
      cardsFrom: "2026-01-01T00:00:00Z",
      votingStart: "2026-02-01T00:00:00Z",
      votingEnd: "2026-02-10T00:00:00Z",
      winners: 3,
      printRun: 100,
    },
    {
      id: "b",
      name: "B",
      cardsFrom: "2026-02-10T00:00:00Z",
      votingStart: "2026-05-01T00:00:00Z",
      votingEnd: "2026-05-10T00:00:00Z",
      winners: 3,
      printRun: 100,
    },
  ],
};

describe("seasons", () => {
  it("content/ugc/seasons.json is valid", () => {
    const raw = JSON.parse(readFileSync(new URL("../../../../content/ugc/seasons.json", import.meta.url), "utf8"));
    expect(() => seasonsConfigSchema.parse(raw)).not.toThrow();
  });

  it("knows the phase of a season", () => {
    const [a] = config.seasons;
    if (!a) throw new Error();
    expect(seasonPhase(a, t("2026-01-15T00:00:00Z"))).toBe("upcoming");
    expect(seasonPhase(a, t("2026-02-05T00:00:00Z"))).toBe("voting");
    expect(seasonPhase(a, t("2026-02-10T00:00:00Z"))).toBe("finished");
  });

  it("shows the voting season, else the last finished, else the next", () => {
    expect(currentSeason(config, t("2026-01-15T00:00:00Z"))?.id).toBe("a");
    expect(currentSeason(config, t("2026-02-05T00:00:00Z"))?.id).toBe("a");
    expect(currentSeason(config, t("2026-03-01T00:00:00Z"))?.id).toBe("a");
    expect(currentSeason(config, t("2026-05-05T00:00:00Z"))?.id).toBe("b");
  });

  it("refuses overlapping voting windows", () => {
    const [a] = config.seasons;
    if (!a) throw new Error();
    const overlapping = {
      ...config,
      seasons: [a, { ...a, id: "c", votingStart: "2026-02-05T00:00:00Z", votingEnd: "2026-03-01T00:00:00Z" }],
    };
    expect(seasonsConfigSchema.safeParse(overlapping).success).toBe(false);
  });
});
