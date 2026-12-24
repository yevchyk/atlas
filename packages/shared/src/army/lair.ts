import type { Campaign } from "../content/campaign";
import type { TroopWilds } from "../content/dwellings";
import type { FieldScenario, Troop } from "../content/field";
import type { Terrain } from "../content/schemas";
import { createRng, pickWeighted, seedFromString } from "../random/rng";
import { enemyOfWorth, troopWorth } from "./army";

export type LairLevel = Campaign["lair"]["levels"][number];

export const lairLevel = (rules: Campaign["lair"], level: number): LairLevel =>
  rules.levels[Math.min(rules.levels.length, Math.max(1, level)) - 1] as LairLevel;

/** The last level belongs to the beast of the day. */
export const beastLevel = (rules: Campaign["lair"]): number => rules.levels.length;

export interface LairArmy {
  /** "Зграя", "Засідка: Щуролов", "Триголовий Змій". */
  name: string;
  /** What to do about them, in one line. */
  hint: string;
  doctrine: FieldScenario["defender"]["doctrine"];
  /** Some of them wait at the sides of the road. */
  flanks: boolean;
  squads: Squads;
  worth: number;
  /** Whose face the lair has on the map: a troop. */
  face: string;
  /** Only the beast of the day: who follows the one who beats it for the first time. */
  beast: { troop: string; joins: number } | null;
}
type Squads = FieldScenario["attacker"]["squads"];
interface Lair {
  id: string;
  level: number;
  terrain: Terrain;
}

export const squadsWorth = (
  squads: ReadonlyArray<{ troop: string; count?: number }>,
  troops: Record<string, Troop>,
): number =>
  Math.round(
    squads.reduce((sum, s) => {
      const troop = troops[s.troop];
      return troop ? sum + troopWorth(troop, s.count) : sum;
    }, 0),
  );

/** A pack, a nest or giants that cannot be about as strong as they should does not live here. */
const NEAR_ENOUGH = 0.8;

/** Who holds a lair: always the same for one lair, beasts of its terrain, stronger with its level. */
export function lairArmy(
  lair: Lair,
  troops: Record<string, Troop>,
  wilds: TroopWilds,
  rules: Campaign["lair"],
): LairArmy {
  const rng = createRng(seedFromString(`big-lair:${lair.id}`));
  const pool = (wilds.byTerrain[lair.terrain] ?? []).filter((w) => {
    const troop = troops[w.troop];
    // A creature that goes alone is not for every lair: that is the beast of the day.
    return troop !== undefined && troop.count > 1;
  });
  const order: Array<{ troop: string }> = [];
  while (pool.length > 0) {
    const next = pickWeighted(
      rng,
      pool.map((w) => w.weight),
    );
    order.push({ troop: (pool.splice(next, 1)[0] as (typeof pool)[number]).troop });
  }
  const level = lairLevel(rules, lair.level);
  const worth = (level.worth * (100 + rng.int(-rules.spread, rules.spread))) / 100;
  if (lair.level >= beastLevel(rules)) return beastArmy(rng, order, worth, troops, rules);

  const able = rules.kinds.flatMap((kind) => {
    if (kind.from > lair.level) return [];
    const { classes, traits } = kind;
    const own = order.filter(({ troop }) => {
      const t = troops[troop] as Troop;
      const any = classes.length + traits.length === 0;
      return any || classes.includes(t.class) || traits.some((trait) => t.traits.includes(trait));
    });
    const squads = own.length > 0 ? enemyOfWorth(own, troops, worth) : [];
    const enough = squads.length >= (kind.flanks ? 3 : 2) && squadsWorth(squads, troops) >= level.worth * NEAR_ENOUGH;
    return enough ? [{ kind, squads }] : [];
  });
  // Where no kind is at home, whoever is there simply stands together.
  const chosen = able[
    able.length > 0
      ? pickWeighted(
          rng,
          able.map((a) => a.kind.weight),
        )
      : 0
  ] ?? {
    kind: rules.kinds[0] as Campaign["lair"]["kinds"][number],
    squads: enemyOfWorth(order, troops, worth),
  };
  const { kind, squads } = chosen;
  const boss = level.boss ? rules.bosses[lair.terrain] : undefined;
  if (boss) {
    // A boss leads the largest crowd: a lone giant needs no leader.
    const lead = squads.reduce((best, s, i) => ((s.count ?? 1) > (squads[best]?.count ?? 1) ? i : best), 0);
    const led = squads[lead];
    if (led) squads[lead] = { ...led, hero: { id: "boss", ...boss } };
  }
  return {
    name: boss ? `${kind.name}: ${boss.name}` : kind.name,
    hint: kind.hint,
    doctrine: kind.doctrine,
    flanks: kind.flanks,
    squads,
    worth: squadsWorth(squads, troops),
    face: squads[0]?.troop ?? "",
    beast: null,
  };
}

/** One great beast and those who run with it. */
function beastArmy(
  rng: ReturnType<typeof createRng>,
  order: Array<{ troop: string }>,
  worth: number,
  troops: Record<string, Troop>,
  { beast }: Campaign["lair"],
): LairArmy {
  const list = beast.troops.filter((b) => troops[b.troop]);
  const chosen = list[
    pickWeighted(
      rng,
      list.map((b) => b.weight),
    )
  ] as (typeof list)[number];
  const troop = troops[chosen.troop] as Troop;
  const others = order.filter((o) => o.troop !== troop.id);
  const squads = [
    { troop: troop.id, count: troop.count },
    ...enemyOfWorth(others.length > 0 ? others : order, troops, worth - troopWorth(troop)),
  ];
  return {
    name: troop.name,
    hint: beast.hint,
    doctrine: beast.doctrine,
    flanks: false,
    squads,
    worth: squadsWorth(squads, troops),
    face: troop.id,
    beast: { troop: troop.id, joins: chosen.joins },
  };
}

/** The treasure of a lair: that of its level and something of its own beside it, so that two lairs are a choice. */
export function lairLoot(lair: Pick<Lair, "id" | "level">, rules: Campaign["lair"]): LairLevel["loot"] {
  const rng = createRng(seedFromString(`lair-loot:${lair.id}`));
  const extra = rules.extras[rng.int(0, rules.extras.length - 1)] ?? {};
  const loot = { ...lairLevel(rules, lair.level).loot };
  for (const [resource, n] of Object.entries(extra) as Array<[keyof typeof loot, number]>) {
    loot[resource] = (loot[resource] ?? 0) + n * lair.level;
  }
  return loot;
}

/** The strongest army that still counts as a bold one against beasts of this worth. */
export const boldWorth = (foe: number, rules: Campaign["lair"]): number => Math.floor((foe * rules.bold.share) / 100);

/** What boldness adds to the treasure of a lair. */
export const boldLoot = (loot: LairLevel["loot"], rules: Campaign["lair"]): LairLevel["loot"] =>
  Object.fromEntries(
    Object.entries(loot)
      .map(([id, n]) => [id, Math.floor(((n ?? 0) * rules.bold.more) / 100)] as const)
      .filter(([, n]) => n > 0),
  );
