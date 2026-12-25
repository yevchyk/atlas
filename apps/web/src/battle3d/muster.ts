import { type Army, type BandView, rankOf } from "@atlas/shared";
import { many } from "../ui/words";
import { type Roster, veterans } from "./data";
import { everybody } from "./squads";

/** Who stands by the fire of the camp: a squad with a name, or the strongest of those who have none yet. */
export interface Standing {
  /** Id of the band, or of the troop that has no name. */
  key: string;
  troop: string;
  band: BandView | null;
  name: string;
  /** What they are known for. */
  deed: string;
  count: number;
  most: number;
  /** The one thing worth knowing about them now. */
  now: { sign: "swords" | "bandage" | "rise" | "star"; text: string };
}

/** With fewer names than this the place by the fire goes to those who may earn one. */
const least = 3;

/** Battles until the next rank; null for those who have the highest. */
export function toNextRank(battles: number): number | null {
  const next = veterans.ranks[rankOf(veterans, battles) + 1];
  return next ? next.battles - battles : null;
}

export function byTheFire(bands: readonly BandView[], army: Army, known: Roster): Standing[] {
  /** Recruits fill squads before a battle, and everybody is counted once. */
  const recruits = { ...army };
  const nowOf = (b: BandView, most: number): Standing["now"] => {
    if (b.battleId) return { sign: "swords", text: "У битві" };
    const gap = most - b.count;
    if (gap > 0) {
      const come = Math.min(gap, recruits[b.troop] ?? 0);
      recruits[b.troop] = (recruits[b.troop] ?? 0) - come;
      return {
        sign: "bandage",
        text: come > 0 ? `+${many(come, ["новачок", "новачки", "новачків"])}` : `Бракує ${gap}`,
      };
    }
    const left = toNextRank(b.battles);
    return left === null
      ? { sign: "star", text: "Легенда" }
      : { sign: "rise", text: `Ранг за ${many(left, ["бій", "бої", "боїв"])}` };
  };
  const named = bands.flatMap((b): Standing[] => {
    const troop = known.troops[b.troop];
    if (!troop) return [];
    const trait = veterans.traits.find((t) => t.id === b.traits.at(-1));
    return [
      {
        key: b.id,
        troop: b.troop,
        band: b,
        name: b.name,
        deed: trait?.name ?? veterans.ranks[rankOf(veterans, b.battles)]?.name ?? "",
        count: b.count,
        most: Math.max(troop.count, b.count),
        now: nowOf(b, troop.count),
      },
    ];
  });
  const nameless = everybody(army, known.troops)
    .filter((s, i, all) => all.findIndex((x) => x.troop === s.troop) === i)
    .slice(0, Math.max(0, least - named.length))
    .map(
      (s): Standing => ({
        key: s.troop,
        troop: s.troop,
        band: null,
        name: known.troops[s.troop]?.name ?? s.troop,
        deed: "Ще без імені",
        count: s.count,
        most: known.troops[s.troop]?.count ?? s.count,
        now: { sign: "star", text: "Ім'я за подвиг" },
      }),
    );
  return [...named, ...nameless];
}
