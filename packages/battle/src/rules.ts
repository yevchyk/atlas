import { elementIds, terrainIds } from "@atlas/shared";
import { z } from "zod";

const attackKindRuleSchema = z.object({
  /** "front": only the enemy front row while anyone there is alive; "any": any living enemy. */
  reach: z.enum(["front", "any"]),
  factor: z.number().positive(),
  /** Hits every living stack in the target's row. */
  area: z.literal("row").optional(),
  /** Also hits the stack right behind the target (same slot, back row) for this share. */
  pierce: z.number().positive().optional(),
  /** Multipliers by the target's row. */
  vsBack: z.number().positive().optional(),
  vsFront: z.number().positive().optional(),
});
export type AttackKindRule = z.infer<typeof attackKindRuleSchema>;

const statusRuleSchema = z.discriminatedUnion("behavior", [
  /** Damage over time: `power` hit points each turn (shields do not stop it). */
  z.object({ behavior: z.literal("dot"), maxTurns: z.number().int().min(1) }),
  /** The stack loses its turns. */
  z.object({ behavior: z.literal("stun"), maxTurns: z.number().int().min(1) }),
  /** Absorbs up to `power` damage from attacks, then breaks. */
  z.object({ behavior: z.literal("shield"), maxTurns: z.number().int().min(1) }),
  /** At the start of its owner's turn, hits a random enemy for `power` (shields absorb it). */
  z.object({ behavior: z.literal("turret"), maxTurns: z.number().int().min(1) }),
  /** Changes attack and defense by these shares while active. */
  z.object({
    behavior: z.literal("modifier"),
    attack: z.number().min(-0.9).max(5).optional(),
    defense: z.number().min(-0.9).max(5).optional(),
    maxTurns: z.number().int().min(1),
  }),
]);
export type StatusRule = z.infer<typeof statusRuleSchema>;

export { type StatusKindId as StatusKind, statusKindIds as statusKinds } from "@atlas/shared";

const elementShares = z.record(z.enum(elementIds), z.number().min(-0.9).max(2));
export const weatherIds = ["clear", "rain", "snow", "storm", "heat", "fog"] as const;
export type WeatherId = (typeof weatherIds)[number];

export const battleRulesSchema = z.object({
  note: z.string().optional(),
  /** Places in each row; a side has a front and a back row. */
  slotsPerRow: z.number().int().min(1).max(6),
  /** After this many rounds without a winner the battle is a draw. */
  maxRounds: z.number().int().min(1).max(200),
  damage: z.object({
    note: z.string().optional(),
    /** Random ± share on every hit. */
    spread: z.number().min(0).max(0.5),
    minimum: z.number().int().min(0),
    /** Each point of attack above the target's defense adds this share... */
    bonusPerPointAbove: z.number().min(0),
    maxMultiplier: z.number().min(1),
    /** ...and each point below takes this share away. */
    penaltyPerPointBelow: z.number().min(0),
    minMultiplier: z.number().positive().max(1),
  }),
  attackKinds: z.object({
    melee: attackKindRuleSchema,
    ranged: attackKindRuleSchema,
    "magic-area": attackKindRuleSchema,
    piercing: attackKindRuleSchema,
    assassin: attackKindRuleSchema,
  }),
  statuses: z.object({
    note: z.string().optional(),
    poison: statusRuleSchema,
    burn: statusRuleSchema,
    stun: statusRuleSchema,
    shield: statusRuleSchema,
    rage: statusRuleSchema,
    armor: statusRuleSchema,
    turret: statusRuleSchema,
    inspire: statusRuleSchema,
  }),
  synergies: z.object({
    note: z.string().optional(),
    thresholds: z
      .array(z.object({ stacks: z.number().int().min(2), attack: z.number().min(0), defense: z.number().min(0) }))
      .refine((t) => t.every((x, i) => i === 0 || x.stacks > (t[i - 1]?.stacks ?? 0)), "thresholds go up"),
  }),
  elements: z.object({
    note: z.string().optional(),
    strong: z.number().min(1),
    weak: z.number().positive().max(1),
    beats: z.record(z.enum(elementIds), z.array(z.enum(elementIds))),
  }),
  terrain: z
    .object({ note: z.string().optional() })
    .catchall(elementShares)
    .superRefine((t, ctx) => {
      for (const key of Object.keys(t)) {
        if (key !== "note" && !(terrainIds as readonly string[]).includes(key)) {
          ctx.addIssue({ code: "custom", message: `unknown terrain "${key}"`, path: [key] });
        }
      }
    }),
  weather: z
    .object({ note: z.string().optional() })
    .catchall(elementShares)
    .superRefine((w, ctx) => {
      for (const key of Object.keys(w)) {
        if (key !== "note" && !(weatherIds as readonly string[]).includes(key)) {
          ctx.addIssue({ code: "custom", message: `unknown weather "${key}"`, path: [key] });
        }
      }
    }),
});
export type BattleRules = z.infer<typeof battleRulesSchema>;

/** Used when a caller passes no rules (tests, Lab). Mirrors content/battle/rules.json. */
export const defaultBattleRules: BattleRules = {
  slotsPerRow: 3,
  maxRounds: 30,
  damage: {
    spread: 0.1,
    minimum: 1,
    bonusPerPointAbove: 0.05,
    maxMultiplier: 3,
    penaltyPerPointBelow: 0.025,
    minMultiplier: 0.3,
  },
  attackKinds: {
    melee: { reach: "front", factor: 1 },
    ranged: { reach: "any", factor: 1 },
    "magic-area": { reach: "any", factor: 0.6, area: "row" },
    piercing: { reach: "front", factor: 1, pierce: 0.5 },
    assassin: { reach: "any", factor: 1, vsBack: 1.25, vsFront: 0.75 },
  },
  statuses: {
    poison: { behavior: "dot", maxTurns: 5 },
    burn: { behavior: "dot", maxTurns: 3 },
    stun: { behavior: "stun", maxTurns: 2 },
    shield: { behavior: "shield", maxTurns: 3 },
    rage: { behavior: "modifier", attack: 0.3, defense: -0.3, maxTurns: 3 },
    armor: { behavior: "modifier", defense: 0.5, maxTurns: 2 },
    turret: { behavior: "turret", maxTurns: 5 },
    inspire: { behavior: "modifier", attack: 0.15, maxTurns: 30 },
  },
  synergies: {
    thresholds: [
      { stacks: 2, attack: 0.05, defense: 0 },
      { stacks: 3, attack: 0.1, defense: 0.05 },
      { stacks: 4, attack: 0.15, defense: 0.1 },
    ],
  },
  elements: {
    strong: 1.25,
    weak: 0.8,
    beats: { water: ["fire"], fire: ["ice"], ice: ["water"], earth: ["electro"], electro: ["air"], air: ["earth"] },
  },
  terrain: {
    forest: { earth: 0.1 },
    water: { water: 0.15, fire: -0.1 },
    meadow: { air: 0.1 },
    mountains: { earth: 0.1, ice: 0.1 },
    industrial: { electro: 0.15 },
    center: { electro: 0.05, fire: 0.05 },
  },
  weather: {
    clear: {},
    rain: { water: 0.15, fire: -0.15 },
    snow: { ice: 0.15, fire: -0.1 },
    storm: { electro: 0.2, air: 0.1 },
    heat: { fire: 0.15, ice: -0.15 },
    fog: { air: -0.1 },
  },
};
