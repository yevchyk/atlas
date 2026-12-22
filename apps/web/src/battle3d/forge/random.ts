import { type HumanParts, type HumanPlace, humanParts, humanPlaces, type ModelRecipe } from "@atlas/shared";
import { beastChoices, beastSlides, birdSlides, humanSlides } from "./words";

const roll = (min: number, max: number) => min + Math.random() * (max - min);
const one = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)] as T;

/** Around the present value, so a dwarf stays small and a giant stays huge. */
function near<T extends object>(build: T, slides: ReadonlyArray<{ key: string; min: number; max: number }>): T {
  const next = { ...build } as Record<string, unknown>;
  for (const s of slides) {
    const now = next[s.key];
    if (typeof now !== "number") continue;
    const value =
      s.key === "height" || s.key === "size" || s.key === "span" ? now * roll(0.82, 1.22) : now * roll(0.8, 1.25);
    next[s.key] = Math.round(Math.min(s.max, Math.max(s.min, value)) * 100) / 100;
  }
  return next as T;
}

/** Things that are rare: most fighters should not wear all of them at once. */
const rare: Partial<Record<HumanPlace, number>> = {
  face: 0.18,
  tail: 0.08,
  back: 0.3,
  shoulders: 0.45,
  cloak: 0.4,
  off: 0.5,
};

/** Another fighter of the same build: new clothes, new proportions, the same people. */
export function randomFighter(recipe: ModelRecipe): ModelRecipe {
  const next: ModelRecipe = { ...recipe };
  if (recipe.human) {
    const parts: Record<string, string> = {};
    for (const place of humanPlaces) {
      const [nothing, ...rest] = humanParts[place];
      const wear = Math.random() < (rare[place] ?? 0.82);
      parts[place] = wear ? one(rest) : nothing;
    }
    // Hands always hold something, feet and body are dressed unless it is a creature of bark or stone.
    if (parts.main === "none") parts.main = "sabre";
    if (recipe.human.build.surface === "skin") {
      if (parts.torso === "bare") parts.torso = "shirt";
      if (parts.legs === "bare") parts.legs = "trousers";
      parts.feet = Math.random() < 0.9 ? "boots" : "bare";
    }
    const sex = one(["male", "female"] as const);
    if (sex === "female") parts.beard = "none";
    next.human = {
      build: near({ ...recipe.human.build, sex }, humanSlides),
      parts: parts as HumanParts,
    };
  }
  if (recipe.beast) {
    const beast = near(recipe.beast, beastSlides) as unknown as Record<string, unknown>;
    for (const key of ["horns", "spikes"] as const) {
      beast[key] = Math.random() < 0.5 ? "none" : one(Object.keys(beastChoices[key].options));
    }
    next.beast = beast as unknown as ModelRecipe["beast"];
  }
  if (recipe.bird) next.bird = near(recipe.bird, birdSlides);
  return next;
}
