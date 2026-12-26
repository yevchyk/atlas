import { z } from "zod";
import { idSchema } from "./schemas";

/**
 * Recipes of 3D fighters: content/models/<id>.json. A recipe names a body, its proportions, the parts it
 * wears and the colours of its materials. packages/models turns it into a mesh, a skeleton and animations,
 * so a new fighter is a new JSON file. `skin` is the painted texture that can be put over it later.
 */

export const modelSlotIds = [
  "skin",
  "hide",
  "hair",
  "cloth",
  "cloth2",
  "trim",
  "leather",
  "metal",
  "metal2",
  "wood",
  "bone",
  "dark",
  "glow",
] as const;
export type ModelSlotId = (typeof modelSlotIds)[number];

export const hexColorSchema = z.string().regex(/^#[0-9a-f]{6}$/, "colours are lowercase #rrggbb");

/** What a human-shaped body can wear or hold, by place. The first entry of each list is "nothing". */
export const humanParts = {
  hair: ["none", "oseledets", "short", "long", "braid", "bun", "wild", "willow"],
  beard: ["none", "moustache", "long-moustache", "beard", "long-beard"],
  hat: [
    "none",
    "papakha",
    "sash-hat",
    "helmet",
    "war-helmet",
    "hood",
    "wreath",
    "fur-hat",
    "horns",
    "scarf",
    "goggles",
    "wide-hat",
    "circlet",
    "antlers",
    "stump",
  ],
  face: ["none", "gas-mask", "bandana", "tusks"],
  torso: ["bare", "zhupan", "shirt", "mail", "lamellar", "cuirass", "field-jacket", "dress", "rags", "robe"],
  legs: ["bare", "sharovary", "trousers", "greaves", "skirt", "loincloth"],
  feet: ["bare", "boots", "hooves", "claws", "roots"],
  shoulders: ["none", "plates", "fur", "leaves", "stones", "moss"],
  cloak: ["none", "cape", "long-cape", "torn-cape", "pelt"],
  back: ["none", "quiver", "backpack", "banner", "bat-wings", "feather-wings"],
  tail: ["none", "imp", "bushy"],
  main: [
    "none",
    "sabre",
    "sword",
    "greatsword",
    "axe",
    "great-axe",
    "mace",
    "club",
    "spear",
    "lance",
    "bow",
    "musket",
    "rifle",
    "staff",
    "sickle",
    "claws",
    "pitchfork",
  ],
  off: ["none", "round-shield", "kite-shield", "buckler", "pistol", "dagger", "lantern", "orb"],
} as const;
export type HumanPlace = keyof typeof humanParts;
export const humanPlaces = Object.keys(humanParts) as HumanPlace[];

const partChoice = <T extends readonly [string, ...string[]]>(names: T) =>
  z.union([z.enum(names), z.array(z.enum(names)).min(1).max(4)]);

/** One part, or a list: fighters of one squad then differ from each other. */
const humanPartsSchema = z
  .object(
    Object.fromEntries(humanPlaces.map((place) => [place, partChoice(humanParts[place]).optional()])) as {
      [P in HumanPlace]: z.ZodOptional<ReturnType<typeof partChoice<(typeof humanParts)[P]>>>;
    },
  )
  .strict();
export type HumanParts = z.infer<typeof humanPartsSchema>;

const share = (min: number, max: number) => z.number().min(min).max(max).default(1);

export const humanBuildSchema = z
  .object({
    sex: z.enum(["male", "female"]).default("male"),
    /** Metres from heel to crown. */
    height: z.number().min(0.5).max(9).default(1.78),
    bulk: share(0.6, 2.2),
    shoulders: share(0.6, 2),
    waist: share(0.6, 2),
    hips: share(0.6, 1.8),
    legs: share(0.6, 1.3),
    arms: share(0.7, 1.7),
    head: share(0.5, 1.8),
    hands: share(0.7, 2.2),
    /** 0 = straight back, 1 = bent like a troll. */
    hunch: z.number().min(0).max(1).default(0),
    /** What the body itself is made of. */
    surface: z.enum(["skin", "bark", "stone", "fur"]).default("skin"),
  })
  .strict();
export type HumanBuild = z.infer<typeof humanBuildSchema>;

export const beastSpecies = ["horse", "wolf", "hound", "bear", "boar", "lion", "elk", "tur", "wyrm", "rat"] as const;
export const beastBuildSchema = z
  .object({
    species: z.enum(beastSpecies),
    /** Overall scale; 1 is the animal's real size. */
    size: z.number().min(0.3).max(6).default(1),
    bulk: share(0.6, 2),
    legs: share(0.5, 1.6),
    neck: share(0.5, 2.2),
    head: share(0.5, 1.8),
    tail: share(0, 2.5),
    heads: z.number().int().min(1).max(3).default(1),
    headShape: z.enum(["own", "eagle", "skull"]).default("own"),
    wings: z.enum(["none", "feather", "membrane"]).default("none"),
    wingSpan: share(0.4, 2.5),
    horns: z.enum(["none", "short", "long", "antlers", "crown"]).default("none"),
    spikes: z.enum(["none", "ridge", "quills", "crystals"]).default("none"),
    /** `ram`: an iron-shod log on a frame, for breaking gates; `gun`, `mortar` and `bolts` shoot from the back. */
    tack: z.enum(["none", "saddle", "caparison", "plate", "ram", "gun", "mortar", "bolts"]).default("none"),
    mane: z.boolean().default(true),
  })
  .strict();
export type BeastBuild = z.infer<typeof beastBuildSchema>;

export const birdBuildSchema = z
  .object({
    kind: z.enum(["crow", "bat"]),
    /** Wing tip to wing tip, metres. */
    span: z.number().min(0.4).max(6).default(1.4),
    bulk: share(0.6, 2),
  })
  .strict();
export type BirdBuild = z.infer<typeof birdBuildSchema>;

/** Peoples of the game; "wild" belongs to nobody. */
export const nationIds = ["volnytsia", "zona", "kniazivstvo", "wild"] as const;
export type NationId = (typeof nationIds)[number];
export const nationSchema = z.enum(nationIds);
/** Nations a player can belong to; the wild ones belong to nobody. */
export const playerNationSchema = nationSchema.exclude(["wild"]);
export type PlayerNation = z.infer<typeof playerNationSchema>;

export const modelRecipeSchema = z
  .object({
    id: idSchema,
    name: z.string().min(1),
    nation: nationSchema,
    /** Place in the army; the battle engine and the banners use it. */
    kind: z.enum(["infantry", "ranged", "cavalry", "flyer", "monster", "swarm", "hero"]),
    /** Existing creature cards that this model shows. */
    creatures: z.array(idSchema).default([]),
    human: z.object({ build: humanBuildSchema.default({}), parts: humanPartsSchema.default({}) }).optional(),
    /** An animal: on its own, or carrying the human as a mount. */
    beast: beastBuildSchema.optional(),
    bird: birdBuildSchema.optional(),
    /** The human flies on a broom instead of standing on the ground. */
    broom: z.boolean().default(false),
    /** Colours of the materials; the rest come from the nation's palette. */
    palette: z.record(z.enum(modelSlotIds), hexColorSchema).default({}),
    /** A painted texture over the whole model (asset id), laid out by the model's skin template. */
    skin: idSchema.optional(),
  })
  .strict()
  .refine((m) => m.human !== undefined || m.beast !== undefined || m.bird !== undefined, {
    message: "a model needs a human, a beast or a bird",
  })
  .refine((m) => !(m.bird && (m.human || m.beast)), { message: "a bird is a whole model on its own" })
  .refine((m) => !m.broom || (m.human !== undefined && m.beast === undefined), {
    message: "only a human without a mount rides a broom",
  });
export type ModelRecipe = z.infer<typeof modelRecipeSchema>;
export type ModelRecipeInput = z.input<typeof modelRecipeSchema>;
