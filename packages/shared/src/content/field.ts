import { z } from "zod";
import { playerNationSchema } from "./models";
import { idSchema } from "./schemas";

/**
 * Big battles on a piece of a real city: the rules, the troops and the fields.
 * Everything is a whole number, because the server and every phone must get exactly the same battle:
 * distances are centimetres, shares are percent, facings are one of 16 directions.
 */

const whole = z.number().int();
const percent = whole.min(0).max(1000);

export const battleFormatIds = ["quick", "medium", "long"] as const;
export type BattleFormatId = (typeof battleFormatIds)[number];

export const troopClassIds = [
  "infantry",
  "spears",
  "ranged",
  "cavalry",
  "flyer",
  "monster",
  "swarm",
  "support",
  "artillery",
] as const;
export type TroopClassId = (typeof troopClassIds)[number];

export const troopTraitIds = [
  /** Set spears: a frontal charge breaks on them. */
  "brace",
  /** Hits the large harder: horses, monsters, gryphons. */
  "anti-large",
  /** Hits the small harder: anybody who stands on two legs or runs in a pack. */
  "anti-infantry",
  /** Hits those in the air harder and looks for them first. */
  "anti-air",
  /** A part of the enemy's defence does not count. */
  "armour-piercing",
  /** Shots from the front do less. */
  "shielded",
  /** Crosses water without a bridge: slowly, and easier to hurt while in it. */
  "swims",
  /** Wounds close by themselves, in a fight too. */
  "regrows",
  /** Cheap lives: nobody else loses heart when they run or fall. */
  "expendable",
  /** Runs in with a crash: the first blow after a run-up is stronger and shakes the enemy. */
  "charge",
  /** Crosses houses, rivers and walls. */
  "flies",
  /** Enemies next to it lose heart. */
  "fear",
  /** Hits several fighters at once: not limited to the front ranks. */
  "sweep",
  /** Hides in parks: cannot be shot at there until it strikes. */
  "stalker",
  /** Mends the most wounded friend nearby. */
  "mender",
  /** Breaks walls and gates faster. */
  "breaker",
  /** Never runs away, fights to the last one. */
  "fearless",
] as const;
export type TroopTraitId = (typeof troopTraitIds)[number];

/** How a squad shoots when it does not shoot like archers do: guns, mortars, engines. */
const shotSchema = z
  .object({
    /** Centimetres. Nobody closer than `least` can be hit. */
    range: whole.min(1000),
    least: whole.min(0).default(0),
    /** A shot every so many ticks. */
    every: whole.min(1).default(1),
    /** Centimetres around the target where others are hit too; 0 for one squad. */
    radius: whole.min(0).default(0),
    /** Over the roofs: houses do not hide from it. */
    high: z.boolean().default(false),
    /** What it does to walls and towers, percent of the usual blow; 0 when it does not aim at them. */
    walls: percent.default(0),
  })
  .strict()
  .refine((s) => s.least < s.range, "a dead zone as wide as the range");
export type TroopShot = z.infer<typeof shotSchema>;

export const troopSchema = z
  .object({
    id: idSchema,
    name: z.string().min(1),
    /** Recipe in content/models. */
    model: idSchema,
    class: z.enum(troopClassIds),
    attack: z.enum(["melee", "ranged", "magic-area", "piercing", "assassin"]),
    /** Fighters in a full squad. */
    count: whole.min(1).max(80),
    /** What a full squad costs by the formula of army/points.ts. Written by `pnpm balance write`, not by hand. */
    points: whole.min(1),
    /** Of one fighter. */
    hp: whole.min(1),
    power: whole.min(1),
    defense: whole.min(0),
    /** Metres per tick, before the base speed from the rules. */
    speed: whole.min(0).max(20),
    traits: z.array(z.enum(troopTraitIds)).default([]),
    /** As big as a horse or bigger: by its class when missing. */
    large: z.boolean().optional(),
    /** One of a kind: a squad of one fighter, and no player has two of them. */
    lone: z.literal(true).optional(),
    shot: shotSchema.optional(),
    /** What it can do once in a while when it is told to: an id in `rules.skills`. */
    skill: idSchema.optional(),
    /** Room one fighter needs on the screen, centimetres. */
    spacing: whole.min(60).max(1500).default(140),
    lore: z.string().default(""),
    /** Two or three sentences for the card: who they are when nobody fights. */
    tale: z.string().max(220).optional(),
  })
  .strict()
  .refine((t) => !t.lone || t.count === 1, "whoever goes alone is a squad of one")
  .refine((t) => (t.class === "artillery") === (t.shot !== undefined), "guns, and only guns, have a shot of their own");
export type Troop = z.infer<typeof troopSchema>;

/** Horses, monsters and whoever is said to be large; everybody else is small. */
export const isLarge = (t: Pick<Troop, "class" | "large">): boolean =>
  t.large ?? (t.class === "cavalry" || t.class === "monster");
/** Hits from afar, one way or another. */
export const shootsAfar = (t: Pick<Troop, "attack">): boolean => t.attack === "ranged" || t.attack === "magic-area";
/** Not made for a hand-to-hand fight: whoever is quick looks for them. */
export const isSoft = (t: Pick<Troop, "class">): boolean =>
  t.class === "ranged" || t.class === "support" || t.class === "artillery";
export const troopListSchema = z.array(troopSchema).min(1);

export const spellIds = ["fire-rain", "thorn-wall", "fog", "regrowth", "rally-call", "stone-skin"] as const;
export type SpellId = (typeof spellIds)[number];

const spellSchema = z
  .object({
    name: z.string().min(1),
    mana: whole.min(0),
    ticks: whole.min(0),
    /** Where it is thrown: a place, an own squad, or around the hero. */
    aim: z.enum(["place", "own-squad", "hero"]),
    /** Centimetres: radius of a circle or half the length of a strip. */
    size: whole.min(0),
    /** Damage per fighter per tick, healing in percent, or a bonus in percent. */
    power: whole.min(0),
    /** `{t}` stands for how long it works: a tick is not the same time in every battle. */
    about: z.string().default(""),
  })
  .strict();

export const giftKinds = [
  /** Strikes and shoots harder, percent. */
  "harder",
  /** Takes so much less damage, percent. */
  "tougher",
  /** Marches faster, percent. */
  "faster",
  /** Loses so much less heart, percent. */
  "steady",
  /** Out of the hand-to-hand, mends so many thousandths of itself every tick. */
  "mending",
  /** One spell costs so much less mana, percent. */
  "thrift",
] as const;
export type GiftKind = (typeof giftKinds)[number];

/** What only this hero can do. It works by itself, for the squads that stay near the hero. */
const giftSchema = z
  .object({
    name: z.string().min(1),
    /** `{n}` stands for the strength at the hero's level. */
    about: z.string().min(1),
    kind: z.enum(giftKinds),
    power: percent.min(1),
    /** Every level after the first adds so much. */
    perLevel: whole.min(0),
    /** Centimetres around the hero. */
    reach: whole.min(0).default(0),
    /** Only troops of these classes; everybody when missing. */
    classes: z.array(z.enum(troopClassIds)).min(1).optional(),
    /** The spell a thrifty hero knows best. */
    spell: z.enum(spellIds).optional(),
  })
  .strict()
  .refine((g) => (g.kind === "thrift" ? g.spell !== undefined : g.reach > 0), "a thrift needs a spell, others a reach")
  .refine(
    (g) => !["tougher", "steady", "thrift"].includes(g.kind) || g.power + g.perLevel * 9 < 80,
    "too strong a gift",
  );
export type Gift = z.infer<typeof giftSchema>;

/** Percent (or thousandths) a gift gives a hero of this level. */
export const giftPower = (gift: Gift, level: number): number => gift.power + gift.perLevel * (Math.max(1, level) - 1);
export const giftText = (gift: Gift, level: number): string =>
  gift.about.replace("{n}", String(giftPower(gift, level)));

/** What lasts on a squad after a skill, percent. */
export const skillEffects = [
  /** Strikes and shoots harder; takes less; marches faster; loses less heart; is hurt less by shots. */
  "harder",
  "tougher",
  "faster",
  "steady",
  "shotproof",
  /** The other way round, for enemies: strikes weaker, takes more, marches slower. */
  "weaker",
  "softer",
  "slower",
] as const;
export type SkillEffect = (typeof skillEffects)[number];
const lasting = z.record(z.enum(skillEffects), percent.min(1));

/** The moment when a skill is worth using: the commander waits for it, and the phone shows it to the player. */
export const skillMoments = [
  /** Hand to hand. */
  "fight",
  /** Shooting at somebody. */
  "shoot",
  /** Under fire. */
  "shot-at",
  /** On the way to an enemy that is near. */
  "run",
  /** Has lost a good part of itself and still fights. */
  "hurt",
] as const;
export type SkillMoment = (typeof skillMoments)[number];

/** What a squad can do once in a while. It costs an order, not mana: mana is for heroes. */
const skillSchema = z
  .object({
    name: z.string().min(1).max(24),
    /** `{t}` stands for how long it works, `{r}` for the rest after it. */
    about: z.string().min(1),
    when: z.enum(skillMoments),
    /** Ticks it works, and ticks before it can be used again. */
    ticks: whole.min(0),
    rest: whole.min(1),
    /** Centimetres around the squad where `friends` and `foes` feel it; without it `foes` is the one enemy in front. */
    reach: whole.min(0).default(0),
    own: lasting.optional(),
    friends: lasting.optional(),
    foes: lasting.optional(),
    /** At once: a blow of so many percent of the usual one at the enemy in front, or at everybody within reach. */
    blow: percent.optional(),
    /** At once: enemies lose so many points of heart. */
    fright: whole.min(1).max(60).optional(),
    /** At once: mends so many percent of the whole squad. */
    mend: whole.min(1).max(60).optional(),
  })
  .strict()
  .refine((s) => s.ticks > 0 || !(s.own || s.friends || s.foes), "what lasts needs ticks")
  .refine((s) => s.own || s.friends || s.foes || s.blow || s.fright || s.mend, "a skill that does nothing")
  .refine((s) => !s.friends || s.reach > 0, "friends need a reach");
export type Skill = z.infer<typeof skillSchema>;

/** What a leader brings besides mana. A leader without a list of spells knows them all. */
export const leaderSkills = {
  gift: idSchema.optional(),
  spells: z.array(z.enum(spellIds)).min(1).optional(),
};

export const structureKinds = ["fence", "gate", "archer-tower", "cannon", "moat", "trap"] as const;
export type StructureKind = (typeof structureKinds)[number];

export const fieldRulesSchema = z
  .object({
    note: z.string().optional(),
    formats: z.record(
      z.enum(battleFormatIds),
      z
        .object({
          tickSeconds: whole.min(1),
          maxTicks: whole.min(1),
          /** From how many ticks to how many most battles last: that is what a player is told before one. */
          usual: z.tuple([whole.min(1), whole.min(1)]),
        })
        .strict(),
    ),
    command: z
      .object({
        start: whole,
        cap: whole,
        /** A unique squad that leads without a hero. */
        leaderCap: whole,
        ticksPerPoint: whole.min(1),
        costs: z
          .object({
            move: whole,
            attack: whole,
            hold: whole,
            stance: whole,
            group: whole,
            disengage: whole,
            rally: whole,
            cast: whole,
            condition: whole,
            skill: whole,
          })
          .strict(),
        groupMax: whole.min(1),
        /** Squads of a joint order stand no farther from each other than this. */
        groupReach: whole.min(0),
        maxWaypoints: whole.min(1),
        /**
         * Zeal: a squad ordered to strike hits `percent` harder for so many blows, then rests for so many ticks
         * before an order can light it again. Only while its army has a hero in line.
         */
        zeal: z.object({ percent, blows: whole.min(1), rest: whole }).strict(),
      })
      .strict(),
    move: z
      .object({
        /** Added to every troop's speed, centimetres per tick. */
        base: whole,
        street: percent,
        park: percent,
        moat: percent,
        /** Those who swim, while they are in the water. */
        water: percent,
        fleeing: percent,
        /** Passing through friends slows both. */
        crowd: percent,
        /** Facing steps (of 16) a marching squad can turn in one tick. */
        turn: whole.min(1).max(8),
        /** Ticks a careful army stands and lets the enemy come; after them it walks forward itself. */
        wait: whole,
        /** Who is `lead` closer to the enemy than the middle of its army slows to `pace`, until `free` is left. */
        early: z.object({ lead: whole, free: whole, pace: percent }).strict(),
        /**
         * An army goes on a broad front: a square on the way of a friend, `reach` to either side of it, costs `price`
         * more for everybody else, for no more than `most` friends. A friend who fights is given `held` round them.
         */
        lane: z.object({ reach: whole, held: whole, price: whole, most: whole }).strict(),
      })
      .strict(),
    body: z
      .object({
        /** Two squads fight when their centres are this close. */
        contact: whole,
        /** Friends keep this far apart when they stand. */
        gap: whole,
      })
      .strict(),
    damage: z
      .object({
        /** The card formula times this percent. */
        scale: percent,
        spread: percent,
        bonusPerPoint: percent,
        maxMultiplier: percent,
        penaltyPerPoint: percent,
        minMultiplier: percent,
        /** Only this many fighters reach the enemy hand to hand. */
        frontRanks: whole.min(1),
        flank: percent,
        rear: percent,
        rangedClose: percent,
        rangedPark: percent,
        rangedCover: percent,
        rangedMoving: percent,
        charge: percent,
        braceReturn: percent,
        antiLarge: percent,
        antiInfantry: percent,
        antiAir: percent,
        /** So much of the enemy's defence does not count for those who pierce it. */
        piercing: percent.max(100),
        /** What a shot from the front does to those with shields. */
        shielded: percent,
        /** What any blow does to whoever swims. */
        inWater: percent,
        /** Thousandths of the whole squad that close every tick on those whose wounds close by themselves. */
        regrows: whole.min(0),
        assassinFlank: percent,
        sweep: percent,
      })
      .strict(),
    range: z.object({ bow: whole, magic: whole, magicRadius: whole, charge: whole }).strict(),
    morale: z
      .object({
        full: whole,
        /** Morale points lost for each percent of the squad killed. */
        perLoss: percent,
        flank: percent,
        rear: percent,
        charge: whole,
        fear: percent,
        friendFlees: whole,
        friendReach: whole,
        /** Hundredths of a point per tick away from the fight. */
        rest: whole,
        heroRest: whole,
        heroReach: whole,
        /** What a rallied squad starts again with. */
        rallied: whole,
        shaken: whole,
      })
      .strict(),
    /** A side is beaten when no more than this share of its squads still stands in line. */
    defeatPercent: percent,
    /** `reach`: how far from the hero a spell can be thrown. */
    mana: z.object({ start: whole, cap: whole, ticksPerPoint: whole.min(1), reach: whole }).strict(),
    spells: z.record(z.enum(spellIds), spellSchema),
    gifts: z.record(idSchema, giftSchema),
    skills: z.record(idSchema, skillSchema),
    conditions: z.object({ enemyNear: whole, moraleLow: whole }).strict(),
    structures: z
      .object({
        fence: z.object({ hp: whole, length: whole }).strict(),
        gate: z.object({ hp: whole, length: whole }).strict(),
        "archer-tower": z
          .object({ hp: whole, range: whole, silent: whole, power: whole, every: whole.min(1) })
          .strict(),
        cannon: z
          .object({ hp: whole, range: whole, silent: whole, power: whole, radius: whole, every: whole.min(1) })
          .strict(),
        moat: z.object({ length: whole }).strict(),
        trap: z.object({ radius: whole, power: whole }).strict(),
        /** What each fighter does to walls, percent of the usual damage. */
        siege: z.object({ usual: percent, breaker: percent }).strict(),
        /** Attackers without orders draw up `near` centimetres from the walls until this `share` of them is there. */
        storm: z.object({ near: whole, share: percent, patience: whole }).strict(),
      })
      .strict(),
  })
  .strict();
export type FieldRules = z.infer<typeof fieldRulesSchema>;

/** A flat list x0, y0, x1, y1… in centimetres from the north-west corner; y grows to the south. */
const outline = z.array(whole).min(4);

export const fieldMapSchema = z
  .object({
    id: idSchema,
    name: z.string().min(1),
    city: z.string().min(1),
    /** Side of the square, centimetres. */
    size: whole.min(1000),
    credit: z.string().min(1),
    buildings: z.array(
      z
        .object({
          outline,
          /** Decimetres from the ground to the eaves. */
          height: whole.min(10).max(1500),
          kind: z.enum(["house", "large", "church", "civic", "tower", "castle"]),
        })
        .strict(),
    ),
    water: z.array(outline),
    parks: z.array(outline),
    squares: z.array(outline),
    streets: z.array(
      z.object({ line: outline, width: whole.min(50), kind: z.enum(["street", "lane", "path"]) }).strict(),
    ),
    bridges: z.array(z.object({ line: outline, width: whole.min(100) }).strict()),
    trees: z.array(whole),
    /** Where the armies line up: centre, half sizes, and the facing (0..15, 0 = north, clockwise). */
    zones: z
      .object({
        attacker: z.object({ x: whole, y: whole, w: whole, h: whole, facing: whole.min(0).max(15) }).strict(),
        defender: z.object({ x: whole, y: whole, w: whole, h: whole, facing: whole.min(0).max(15) }).strict(),
      })
      .strict(),
  })
  .strict();
export type FieldMap = z.infer<typeof fieldMapSchema>;

const place = z.object({ x: whole, y: whole }).strict();

/** What a squad has learned: a little on top of what its troop can do. Power and steadiness are percent. */
export const drillSchema = z
  .object({
    power: whole.min(0).max(50).optional(),
    defense: whole.min(0).max(10).optional(),
    speed: whole.min(0).max(5).optional(),
    /** So much less heart lost to wounds, blows from behind and fear. */
    steady: whole.min(0).max(60).optional(),
  })
  .strict();
export type Drill = z.infer<typeof drillSchema>;

/** A squad with a name of its own: it has come through battles together. */
export const squadBandSchema = z
  .object({
    id: z.string().min(1).max(40),
    name: z.string().min(1).max(40),
    /** Place in the list of ranks, from 0. */
    rank: whole.min(0).max(9),
    scars: whole.min(0),
    traits: z.array(idSchema).max(6),
    drill: drillSchema,
  })
  .strict();
export type SquadBand = z.infer<typeof squadBandSchema>;

/** How the game's own commander leads a side. */
export const doctrineSchema = z.enum(["aggressive", "defensive", "focus-strongest", "protect-temporary"]);

const armySchema = z
  .object({
    name: z.string().min(1),
    doctrine: doctrineSchema,
    squads: z
      .array(
        z
          .object({
            troop: idSchema,
            /** Fighters alive now; a full squad by default. */
            count: whole.min(1).optional(),
            temporary: z.boolean().optional(),
            band: squadBandSchema.optional(),
            hero: z
              .object({
                id: idSchema,
                name: z.string().min(1),
                model: idSchema,
                mana: whole.min(0).optional(),
                level: whole.min(1).max(50).optional(),
                ...leaderSkills,
              })
              .strict()
              .optional(),
            at: z
              .object({ x: whole, y: whole, dir: whole.min(0).max(15).optional() })
              .strict()
              .optional(),
          })
          .strict(),
      )
      .min(1)
      .max(12),
  })
  .strict();

/** A ready battle: who meets whom and where. content/battle/scenarios/<id>.json */
export const fieldScenarioSchema = z
  .object({
    id: idSchema,
    name: z.string().min(1),
    /** The place whose ground it is, in two or three words. */
    where: z.string().min(1).max(28).optional(),
    about: z.string().min(1),
    /** The same told to somebody who comes with an army of their own: who stands there and what the ground is like. */
    ground: z.string().min(1).optional(),
    /** Field in content/battle/fields. */
    map: idSchema,
    /** It is fought on the streets by the player's own castle; `map` is for the Lab, where nobody has one. */
    home: z.literal(true).optional(),
    format: z.enum(battleFormatIds).default("quick"),
    /** Strength of the enemy against the player's own army, percent: walls and streets change what is even. */
    foeShare: whole.min(20).max(400).default(100),
    /** The side the player leads. */
    player: z.enum(["attacker", "defender"]).default("attacker"),
    /** The castle's keep: stands at its public point, never at anyone's real home. */
    castle: place
      .extend({
        size: whole.min(600).max(4000),
        /** Whose it is and how grand their town hall: the keep looks like the one in their yard. */
        nation: playerNationSchema.optional(),
        hall: whole.min(1).max(20).optional(),
        /** The battle only goes on beside it: nobody takes it, and no rules of a siege hold. */
        aside: z.literal(true).optional(),
      })
      .strict()
      .optional(),
    /** Zones of this battle, when the map's own ones do not fit. */
    zones: fieldMapSchema.shape.zones.optional(),
    attacker: armySchema,
    defender: armySchema,
    structures: z
      .array(
        z
          .object({
            kind: z.enum(structureKinds),
            side: z.enum(["attacker", "defender"]),
            a: place,
            b: place.optional(),
          })
          .strict(),
      )
      .default([]),
  })
  .strict();
export type FieldScenario = z.infer<typeof fieldScenarioSchema>;
