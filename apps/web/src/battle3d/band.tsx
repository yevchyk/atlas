import {
  type Band,
  type BandView,
  createRng,
  type Drill,
  drillOf,
  rankOf,
  seedFromString,
  type VeteranTrait,
} from "@atlas/shared";
import { veterans } from "./data";
import "./battle3d.css";
import "./veterans.css";

/** What a card shows of a squad's past. */
export interface BandFace {
  id: string;
  name: string;
  rank: number;
  scars: number;
}
export const faceOfBand = (b: Pick<BandView, "id" | "name" | "battles" | "scars">): BandFace => ({
  id: b.id,
  name: b.name,
  rank: rankOf(veterans, b.battles),
  scars: b.scars,
});

export const traitOf = (id: string): VeteranTrait | undefined => veterans.traits.find((t) => t.id === id);

const words: Record<keyof Drill, (n: number) => string> = {
  power: (n) => `удар +${n}%`,
  defense: (n) => `захист +${n}`,
  speed: (n) => `хід +${n}`,
  steady: (n) => `дух міцніший на ${n}%`,
};
export const drillText = (drill: Drill): string =>
  (Object.entries(drill) as Array<[keyof Drill, number]>).map(([key, n]) => words[key](n)).join(", ");

/** Cuts over the painting, always the same ones for the same squad: x, y, length and turn in a 100 × 146 card. */
const cuts = [
  [34, 62, 74, -52],
  [70, 40, 58, 38],
  [58, 84, 66, -24],
  [22, 34, 50, -70],
  [78, 72, 52, -58],
] as const;

/** A tear in the canvas: thin at the ends, uneven in between. `wide` is half of its middle. */
function tear(long: number, wide: number, seed: number): string {
  const rng = createRng(seed);
  const steps = 16;
  const edge = (side: 1 | -1) =>
    Array.from({ length: steps - 1 }, (_, i) => {
      const at = (i + 1) / steps;
      const swell = Math.sin(Math.PI * at) ** 0.7 * wide * (0.6 + rng.int(0, 80) / 100);
      // The whole line bends a little, as a blow with an arm does.
      const bend = Math.sin(Math.PI * at) * long * 0.05;
      return `${((at - 0.5) * long).toFixed(1)} ${(bend + side * swell).toFixed(1)}`;
    });
  return `M${-long / 2} 0L${edge(-1).join("L")}L${long / 2} 0L${edge(1).reverse().join("L")}Z`;
}

export function Scars({ of }: { of: Pick<BandFace, "id" | "scars"> }) {
  if (of.scars === 0) return null;
  const seed = seedFromString(of.id);
  const first = seed % cuts.length;
  const list = Array.from({ length: Math.min(of.scars, cuts.length) }, (_, i) => cuts[(first + i * 2) % cuts.length]);
  return (
    <svg className="fb-scars" viewBox="0 0 100 146" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {list.map((cut, i) => {
        if (!cut) return null;
        const [x, y, long, turn] = cut;
        return (
          <g key={`${x}-${y}`} transform={`translate(${x} ${y}) rotate(${turn + (seed % 9) - 4})`}>
            <path className="torn" d={tear(long, 1.9, seed + i)} transform="translate(0 0.7)" />
            <path className="light" d={tear(long, 1.15, seed + i)} />
            <path className="cut" d={tear(long * 0.97, 0.7, seed + i + 7)} />
          </g>
        );
      })}
    </svg>
  );
}

/** One stripe for every rank. */
export function Stripes({ rank }: { rank: number }) {
  const high = 5 + rank * 4;
  return (
    <svg className="fb-stripes" viewBox={`0 0 14 ${high + 5}`} role="img" aria-label={veterans.ranks[rank]?.name}>
      {Array.from({ length: rank + 1 }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: stripes are a counter, their order is their identity
        <path key={i} d={`M1.500 ${i * 4 + 6}L7 ${i * 4 + 2}l5.500 4`} />
      ))}
    </svg>
  );
}

/** A line of its story: battles, victories, the felled. */
export const storyOf = (b: { battles: number; wins?: number; kills: number }): string =>
  [
    `${b.battles} ${plural(b.battles, "битва", "битви", "битв")}`,
    b.wins ? `${b.wins} ${plural(b.wins, "перемога", "перемоги", "перемог")}` : null,
    b.kills > 0 ? `здолали ${b.kills}` : null,
  ]
    .filter(Boolean)
    .join(", ");

export function plural(n: number, one: string, few: string, many: string): string {
  const [ten, hundred] = [n % 10, n % 100];
  if (ten === 1 && hundred !== 11) return one;
  return ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14) ? few : many;
}

/** Everything a band adds to its troop, for the numbers on the card. */
export const bonusOf = (b: Pick<Band, "battles" | "traits">): Drill => drillOf(veterans, b);
