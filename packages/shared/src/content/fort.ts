import { z } from "zod";
import { battleFormatIds, leaderSkills, structureKinds } from "./field";
import { playerNationSchema } from "./models";
import { idSchema, resourceIdSchema } from "./schemas";

const whole = z.number().int().min(0);
const percent = whole.max(100);
const price = z.record(resourceIdSchema, whole);
const byKind = <T extends z.ZodTypeAny>(value: T) =>
  z.object(Object.fromEntries(structureKinds.map((k) => [k, value])) as Record<(typeof structureKinds)[number], T>);

/** The sides of a field, and so of a castle: the enemy comes from one of them. */
export const castleSides = ["north", "east", "south", "west"] as const;
export type CastleSide = (typeof castleSides)[number];

/** content/battle/fort.json: how a player fortifies their castle, and what a siege of it is like. */
export const fortRulesSchema = z
  .object({
    note: z.string().optional(),
    /** The square around the keep: so many cells along a side, each `step` centimetres. An even number. */
    cells: whole.min(4).max(24).multipleOf(2),
    step: whole.min(500).max(2000),
    /** Side of the keep, centimetres. */
    keep: whole.min(600).max(4000),
    /** The building of the castle that gives the yard, by its id. */
    building: idSchema,
    /**
     * Forbidden zones of the world (content/world/forbidden.json) that may lie on the field of a castle: nobody walks
     * there for real, and a river is a wall.
     */
    beside: z.array(z.string().min(1)),
    /**
     * What it gives at level 1, 2, 3…: the side of the yard in cells, an even number; how far from the keep the
     * ready-made wall goes; and how many pieces of each kind may stand.
     */
    limits: z
      .array(
        byKind(whole)
          .extend({ yard: whole.min(4).max(24).multipleOf(2), ring: whole.min(1) })
          .strict(),
      )
      .min(1),
    cost: byKind(price).strict(),
    /** Of the price: back when a piece is taken down, and for mending what a siege has broken. */
    refundShare: percent,
    repairShare: percent,
    garrison: z
      .object({
        /** Squads of the owner's own that may stay in the castle. */
        most: whole.min(1).max(12),
        /** Townsfolk who take up arms: they cost nothing and belong to nobody's army. By town-hall level. */
        militia: z.record(playerNationSchema, z.array(idSchema).min(1)),
        militiaSquads: z.array(whole).min(1),
        /** So many squads more for every side that water has shut: nobody has to guard it. */
        waterSquads: whole.max(3),
        /** How full their squads are. */
        militiaShare: percent.min(1),
        /** Who leads the defence: the player's own heroes stay free for other battles. */
        castellans: z.record(
          playerNationSchema,
          z.object({ name: z.string().min(1), model: idSchema, ...leaderSkills }).strict(),
        ),
      })
      .strict(),
    siege: z
      .object({
        format: z.enum(battleFormatIds),
        /** The besieger may line up for so long; then the battle starts by itself, for the owner cannot wait forever. */
        deployMinutes: whole.min(1),
        /** Over the water comes only an army with this share of its squads that fly or swim, percent. */
        crossShare: percent,
        /** What the price of a siege buys: helpers who go with the army for this one battle. They cannot swim. */
        engines: z.array(z.object({ troop: idSchema, count: whole.min(1) }).strict()),
        /** A drill: the horde tries the walls, nobody loses anything. */
        drillFormat: z.enum(battleFormatIds),
        drillWorth: z.array(whole.min(100)).min(1),
      })
      .strict(),
  })
  .strict()
  .refine((r) => r.limits.every((l) => l.yard <= r.cells), "a yard cannot be larger than the square of cells");
export type FortRules = z.infer<typeof fortRulesSchema>;

/**
 * A piece of a fort. Fences, gates and moats lie on a line of the grid: from the corner (x, y) one step to
 * the east (`h`) or to the south (`v`). Towers, cannons and traps stand in the cell whose corner is (x, y).
 */
export const fortPieceSchema = z
  .object({
    kind: z.enum(structureKinds),
    x: whole.max(24),
    y: whole.max(24),
    dir: z.enum(["h", "v"]).optional(),
    /** Broken in a siege: does not stand on the field until it is mended. */
    broken: z.literal(true).optional(),
  })
  .strict();
export type FortPiece = z.infer<typeof fortPieceSchema>;

export const isWall = (kind: FortPiece["kind"]): boolean => kind === "fence" || kind === "gate" || kind === "moat";
/** What the yard of a castle holds at a level of its building; the last level of the list holds for all higher ones. */
export const fortLimits = (rules: FortRules, level: number): FortRules["limits"][number] =>
  rules.limits[Math.min(rules.limits.length, Math.max(1, level)) - 1] as FortRules["limits"][number];
