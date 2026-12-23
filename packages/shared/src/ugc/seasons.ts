import { z } from "zod";

export const seasonSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    name: z.string().min(1),
    /** Cards approved from this moment until the end of voting take part. */
    cardsFrom: z.string().datetime(),
    votingStart: z.string().datetime(),
    votingEnd: z.string().datetime(),
    /** How many top cards become the season's winners (issue U14). */
    winners: z.number().int().min(1).max(20),
    /** Numbered copies of a winner that can be recruited. */
    printRun: z.number().int().min(1),
  })
  .refine((s) => Date.parse(s.cardsFrom) <= Date.parse(s.votingEnd), { message: "cardsFrom after votingEnd" })
  .refine((s) => Date.parse(s.votingStart) < Date.parse(s.votingEnd), { message: "voting ends before it starts" });
export type Season = z.infer<typeof seasonSchema>;

export const seasonsConfigSchema = z
  .object({
    note: z.string().optional(),
    votesPerPlayer: z.number().int().min(1),
    minPlayerLevel: z.number().int().min(1),
    seasons: z.array(seasonSchema),
  })
  .refine((c) => new Set(c.seasons.map((s) => s.id)).size === c.seasons.length, { message: "season ids repeat" })
  .refine(
    (c) => {
      const sorted = [...c.seasons].sort((a, b) => Date.parse(a.votingStart) - Date.parse(b.votingStart));
      return sorted.every((s, i) => i === 0 || Date.parse(s.votingStart) >= Date.parse(sorted[i - 1]?.votingEnd ?? ""));
    },
    { message: "voting windows overlap" },
  );
export type SeasonsConfig = z.infer<typeof seasonsConfigSchema>;

export type SeasonPhase = "upcoming" | "voting" | "finished";

export function seasonPhase(season: Season, now: number): SeasonPhase {
  if (now < Date.parse(season.votingStart)) return "upcoming";
  if (now < Date.parse(season.votingEnd)) return "voting";
  return "finished";
}

/** The season to show now: the one voting, else the last finished, else the next one. */
export function currentSeason(config: SeasonsConfig, now: number): Season | null {
  const byStart = [...config.seasons].sort((a, b) => Date.parse(a.votingStart) - Date.parse(b.votingStart));
  const voting = byStart.find((s) => seasonPhase(s, now) === "voting");
  if (voting) return voting;
  const finished = byStart.filter((s) => seasonPhase(s, now) === "finished").at(-1);
  return finished ?? byStart.find((s) => seasonPhase(s, now) === "upcoming") ?? null;
}
