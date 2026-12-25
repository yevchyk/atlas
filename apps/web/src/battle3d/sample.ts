import {
  type BandView,
  type FallenBand,
  type LeaderView,
  type PlayerNation,
  spellIds,
  spellsKnown,
} from "@atlas/shared";
import { leaderRules } from "./data";

/** The captain of a nation where nobody has fought yet. */
export function sampleLeaders(nation: PlayerNation): LeaderView[] {
  const captain = leaderRules.captains[nation];
  if (!captain) return [];
  const { spells, next } = spellsKnown(captain.spells ?? spellIds, 1, leaderRules.spellsByLevel);
  const { name, model, gift = null } = captain;
  return [
    {
      id: "captain",
      name,
      title: null,
      model,
      level: 1,
      gift,
      spells,
      nextSpell: next,
      battleId: null,
      outUntil: null,
    },
  ];
}

/** Squads with names for the try-out of the barracks: there nobody fights, so nobody could earn one. */
const band = (more: Omit<BandView, "id" | "battleId">): BandView => ({
  id: `try-${more.troop}`,
  battleId: null,
  ...more,
});

export const sampleBands: Record<PlayerNation, BandView[]> = {
  volnytsia: [
    band({
      troop: "strilets",
      name: "Сухий порох",
      count: 31,
      battles: 7,
      wins: 5,
      kills: 164,
      scars: 1,
      traits: ["sharp", "steady"],
    }),
    band({
      troop: "kozak",
      name: "Гірка сіль",
      count: 22,
      battles: 12,
      wins: 8,
      kills: 211,
      scars: 3,
      traits: ["bridge", "last", "breach"],
    }),
    band({
      troop: "vershnyk",
      name: "Довга пилюка",
      count: 18,
      battles: 1,
      wins: 1,
      kills: 26,
      scars: 0,
      traits: ["onrush"],
    }),
  ],
  kniazivstvo: [
    band({
      troop: "druzhynnyk",
      name: "Частокіл",
      count: 37,
      battles: 6,
      wins: 5,
      kills: 98,
      scars: 1,
      traits: ["bridge"],
    }),
    band({
      troop: "vytiaz",
      name: "Сухий грім",
      count: 11,
      battles: 4,
      wins: 2,
      kills: 77,
      scars: 2,
      traits: ["onrush", "hunters"],
    }),
  ],
  zona: [
    band({ troop: "vepr", name: "Баламут", count: 3, battles: 5, wins: 3, kills: 120, scars: 2, traits: ["breach"] }),
    band({ troop: "pes", name: "Рвані вуха", count: 33, battles: 2, wins: 2, kills: 41, scars: 0, traits: ["flank"] }),
  ],
};

export const sampleFallen: FallenBand[] = [
  {
    id: "try-fallen",
    troop: "kozak",
    name: "Третій дзвін",
    battles: 9,
    kills: 140,
    traits: ["steady"],
    where: "Облога на Басовому Куті",
    at: "2026-12-20T18:00:00.000Z",
  },
];
