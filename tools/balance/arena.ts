/**
 * The arena: armies led by the game's own commander fight again and again, and what is left of them says who is
 * stronger. Used to find out what a trait or a skill is really worth (docs/troop-points.md).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  createFieldBattle,
  type FieldContext,
  type FieldGrid,
  playField,
  prepareField,
  type SquadSetup,
  strengthLeft,
} from "../../packages/battle/src/field";
import {
  createRng,
  type FieldMap,
  fieldMapSchema,
  fieldRulesSchema,
  fieldScenarioSchema,
  type PointsBook,
  pointRulesSchema,
  type Rng,
  type Troop,
  troopListSchema,
} from "../../packages/shared/src/index";

const dir = fileURLToPath(new URL("../../content/battle/", import.meta.url));
const read = (path: string): unknown => JSON.parse(readFileSync(dir + path, "utf8"));

export const loadContext = (): FieldContext => ({
  rules: fieldRulesSchema.parse(read("field.json")),
  troops: Object.fromEntries(troopListSchema.parse(read("troops.json")).map((t) => [t.id, t])),
});

/** Everything the price of a fighter is made of. */
export function loadBook(): PointsBook {
  const { damage, skills } = fieldRulesSchema.parse(read("field.json"));
  return { points: pointRulesSchema.parse(read("points.json")), damage, skills };
}

/** Two known grounds, narrow streets and a meadow with a river, each played from both ends. */
export function loadGrounds(): FieldGrid[] {
  return ["rynok-streets", "basiv-kut-meadow"].flatMap((id) => {
    const scenario = fieldScenarioSchema.parse(read(`scenarios/${id}.json`));
    const map: FieldMap = fieldMapSchema.parse(read(`fields/${scenario.map}.json`));
    const zones = scenario.zones ?? map.zones;
    return [zones, { attacker: zones.defender, defender: zones.attacker }].map((z) =>
      prepareField({ ...map, zones: z }),
    );
  });
}

/** Open ground with a park or two: quick to play, for finding out what one trait more is worth. */
export function openGrounds([first]: readonly FieldGrid[]): FieldGrid[] {
  const { map } = first as FieldGrid;
  const west = { x: 9500, y: 16000, w: 3000, h: 9000, facing: 4 };
  const east = { x: 22500, y: 16000, w: 3000, h: 9000, facing: 12 };
  const bare = {
    ...map,
    buildings: [],
    water: [],
    streets: [],
    bridges: [],
    squares: [],
    parks: map.parks.slice(0, 3),
  };
  return [
    prepareField({ ...bare, zones: { attacker: west, defender: east } }),
    prepareField({ ...bare, zones: { attacker: east, defender: west } }),
  ];
}

/** What is left of the first army minus what is left of the second, thousandths. */
export function fightOut(
  context: FieldContext,
  grid: FieldGrid,
  one: readonly SquadSetup[],
  two: readonly SquadSetup[],
  seed: number,
): { margin: number; ticks: number } {
  const battle = createFieldBattle(
    {
      id: "arena",
      seed,
      format: "quick",
      attacker: { doctrine: "aggressive", squads: [...one] },
      defender: { doctrine: "aggressive", squads: [...two] },
      siege: false,
    },
    grid,
    context,
  );
  playField(battle, grid, context, 240, ["attacker", "defender"]);
  return { margin: strengthLeft(battle, "attacker") - strengthLeft(battle, "defender"), ticks: battle.tick };
}

/** Who stands beside those who are measured: one of every line, so that every trait meets somebody it is made for. */
const lines: ReadonlyArray<readonly string[]> = [
  ["kozak", "druzhynnyk", "polianytsia", "kharakternyk"],
  ["kozak", "druzhynnyk", "shukachka", "chort"],
  ["strilets", "strilchynia", "luchnytsia", "stalker", "mavka"],
  ["vershnyk", "vytiaz", "voievodynia", "wolf", "pes"],
  ["bear", "vepr", "moss-sentinel", "gryphon"],
  ["litavytsia", "vidma", "kruky", "netopyry", "rats"],
];

/** The company of one battle: the same on both sides, another one every time. The first of them leads. */
function company(rng: Rng): SquadSetup[] {
  return lines.map((line, i) => ({
    troop: line[rng.int(0, line.length - 1)] as string,
    ...(i === 0 ? { hero: { id: "h", name: "h", model: "kozak" } } : {}),
  }));
}

function shuffled<T>(list: readonly T[], rng: Rng): T[] {
  const next = [...list];
  for (let i = next.length - 1; i > 0; i--) {
    const k = rng.int(0, i);
    [next[i], next[k]] = [next[k] as T, next[i] as T];
  }
  return next;
}

/** The ruler: plain infantry without traits or skills. Its strength is `s` percent of the usual one. */
export function rulerOf(s: number): Troop {
  return {
    id: "ruler",
    name: "ruler",
    model: "kozak",
    class: "infantry",
    attack: "melee",
    count: 40,
    points: 300,
    hp: Math.max(1, Math.round((50 * s * s) / 10_000)),
    power: 5,
    defense: 3,
    speed: 5,
    traits: [],
    spacing: 140,
    lore: "",
  };
}

/** How strong a squad is against the ruler, percent: `squads` of them beside the core against as many rulers. */
export function measure(
  context: FieldContext,
  grounds: readonly FieldGrid[],
  troop: Troop,
  { rounds = 6, squads = 2, count = troop.count }: { rounds?: number; squads?: number; count?: number } = {},
): { strength: number; error: number } {
  const troops = { ...context.troops, [troop.id]: troop };
  const some = (id: string, n?: number): SquadSetup[] =>
    Array.from({ length: squads }, () => ({ troop: id, ...(n === undefined ? {} : { count: n }) }));
  const at = (s: number, from: number): number[] => {
    const own = { rules: context.rules, troops: { ...troops, ruler: rulerOf(s) } };
    const all: number[] = [];
    for (let r = 0; r < rounds; r++)
      for (const [g, grid] of grounds.entries()) {
        const seed = 1000 * (from + r) + g * 17 + 5;
        const rng = createRng(seed);
        const friends = company(rng);
        const mine = shuffled([...friends, ...some(troop.id, count)], rng);
        const theirs = shuffled([...friends, ...some("ruler")], rng);
        // Whoever attacks must not matter, so both take turns.
        all.push(fightOut(own, grid, mine, theirs, seed).margin);
        all.push(-fightOut(own, grid, theirs, mine, seed + 7).margin);
      }
    return all;
  };
  const mean = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  // The margin falls with the logarithm of the ruler: look for the place where it is zero, closer every time.
  const seen: Array<{ x: number; y: number }> = [];
  let guess = 100;
  const errors: number[] = [];
  for (let i = 0; i < 5; i++) {
    const all = at(guess, i * 50);
    const y = mean(all);
    errors.push(mean(all.map((v) => (v - y) ** 2)) / all.length);
    seen.push({ x: Math.log(guess), y });
    let slope = -900;
    if (seen.length > 1) {
      const [mx, my] = [mean(seen.map((p) => p.x)), mean(seen.map((p) => p.y))];
      const top = seen.reduce((sum, p) => sum + (p.x - mx) * (p.y - my), 0);
      const low = seen.reduce((sum, p) => sum + (p.x - mx) ** 2, 0);
      if (low > 0.002) slope = Math.min(-400, Math.max(-2500, top / low));
      const zero = mx - my / slope;
      guess = Math.exp(Math.min(Math.log(400), Math.max(Math.log(25), zero)));
    } else guess = Math.exp(Math.min(Math.log(400), Math.max(Math.log(25), Math.log(guess) - y / slope)));
  }
  // About 900 thousandths of margin to one power of e of strength; every look adds its part.
  return { strength: guess, error: (Math.sqrt(mean(errors) / errors.length) / 900) * guess };
}
