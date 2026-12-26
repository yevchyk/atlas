import {
  type BattleFormatId,
  createRng,
  type FieldRules,
  type GiftKind,
  isLarge,
  isSoft,
  type Rng,
  shootsAfar,
  type Troop,
} from "@atlas/shared";
import { feltGift, type GiftedLeaders, giftedLeaders, knowsSpell } from "./gifts";
import {
  alongLine,
  barrier,
  cellAt,
  type FieldGrid,
  findWay,
  ground,
  lineIsFree,
  nearestFree,
  sees,
  solid,
  wallReach,
} from "./grid";
import { ahead, clamp, compass, distance, div, facing, facingGap, type Point, pct, turnTo } from "./math";
import { applyOrder, inLine } from "./orders";
import { effectOf, effectPower, useSkill } from "./skills";
import {
  type FieldBattle,
  type FieldContext,
  type FieldEvent,
  type FieldSide,
  type FieldStructure,
  fieldSides,
  otherSide,
  type Squad,
} from "./types";

const onField = (s: Squad) => s.status === "line" || s.status === "fleeing";

/** Living fighters of a squad. */
export const fightersOf = (s: Squad, troop: Troop): number => Math.ceil(s.hp / (troop.hp * 100));

/** What one tick of fire takes: it licks everyone in the circle, but a giant burns no faster than a few men. */
export const scorch = (s: Squad, troop: Troop, power: number): number =>
  Math.min(fightersOf(s, troop) * power * 100, div(s.maxHp, 9) + power * 400);

const isWall = (s: FieldStructure) => s.kind === "fence" || s.kind === "gate";
const middle = (s: FieldStructure): Point => ({ x: div(s.a.x + s.b.x, 2), y: div(s.a.y + s.b.y, 2) });
const standing = (s: FieldStructure) => s.hp > 0;

/** The closest point of a wall to `p`. */
function closestOn(s: { a: Point; b: Point }, p: Point): Point {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return s.a;
  const t = clamp((p.x - s.a.x) * dx + (p.y - s.a.y) * dy, 0, len2);
  return { x: s.a.x + div(dx * t, len2), y: s.a.y + div(dy * t, len2) };
}

/** Everything that is worked out once at the start of a tick: a frozen picture both armies act on. */
class Snapshot {
  readonly blocks: Uint8Array;
  readonly moat: Uint8Array;
  private readonly moatAt = new Map<number, number>();
  /** For every square with a wall on it, the wall's number in the list. */
  readonly wallAt = new Map<number, number>();
  /** Squares near enemies, by the side that should keep away from them. */
  private danger: Record<FieldSide, Uint8Array>;
  /** How many squads of a side are going over a square, and which squares each of them has taken. */
  private lanes: Record<FieldSide, Uint8Array>;
  private taken = new Map<Squad, Set<number>>();
  private touching = new Map<string, boolean>();
  private leaders: GiftedLeaders;

  constructor(
    readonly battle: FieldBattle,
    readonly grid: FieldGrid,
    readonly context: FieldContext,
  ) {
    const { n } = grid;
    this.leaders = giftedLeaders(battle, context.rules);
    this.blocks = new Uint8Array(n * n);
    this.moat = new Uint8Array(n * n);
    battle.structures.forEach((s, i) => {
      if (!standing(s)) return;
      if (s.kind === "moat") {
        alongLine(n, [s.a.x, s.a.y, s.b.x, s.b.y], 260, (c) => {
          this.moat[c] = 1;
          this.moatAt.set(c, i);
        });
      }
      if (!isWall(s)) return;
      const own = s.side === "attacker";
      const value =
        s.kind === "gate"
          ? own
            ? barrier.attackerGate
            : barrier.defenderGate
          : own
            ? barrier.attackerWall
            : barrier.defenderWall;
      alongLine(n, [s.a.x, s.a.y, s.b.x, s.b.y], wallReach, (c) => {
        this.blocks[c] = value;
        this.wallAt.set(c, i);
      });
    });
    for (const z of battle.zones) {
      if (z.kind !== "thorn-wall" || !z.to) continue;
      alongLine(n, [z.at.x, z.at.y, z.to.x, z.to.y], 170, (c) => {
        this.blocks[c] = barrier.thorns;
      });
    }
    this.danger = { attacker: new Uint8Array(n * n), defender: new Uint8Array(n * n) };
    for (const s of battle.squads) {
      if (!inLine(s)) continue;
      const at = this.danger[otherSide(s.side)];
      alongLine(n, [s.x, s.y, s.x, s.y], 1700, (c) => {
        at[c] = 1;
      });
    }
    this.lanes = { attacker: new Uint8Array(n * n), defender: new Uint8Array(n * n) };
    for (const s of battle.squads) this.takeLane(s);
  }

  /** The way a squad goes now is taken: friends look for another one beside it. */
  takeLane(s: Squad): void {
    const lanes = this.lanes[s.side];
    for (const c of this.taken.get(s) ?? []) (lanes[c] as number)--;
    this.taken.delete(s);
    if (!inLine(s) || this.troop(s).traits.includes("flies")) return;
    const cells = new Set<number>();
    const { reach, held } = this.context.rules.move.lane;
    const line = [s, ...(s.fighting || s.way.length === 0 ? [s] : s.way)].flatMap((p) => [p.x, p.y]);
    alongLine(this.grid.n, line, s.fighting ? held : reach, (c) => cells.add(c));
    for (const c of cells) (lanes[c] as number)++;
    this.taken.set(s, cells);
  }

  troop(s: Squad): Troop {
    return this.context.troops[s.troop] as Troop;
  }

  swims(s: Squad): boolean {
    return this.troop(s).traits.includes("swims");
  }

  /** In the water: only those who swim ever are. */
  wet(s: Squad): boolean {
    return this.swims(s) && this.grid.ground[cellAt(this.grid, s)] === ground.water;
  }

  /** What the gifts of heroes nearby give this squad, 0 for nothing. */
  gift(s: Squad, kind: GiftKind): number {
    return feltGift(this.leaders, s, kind, this.context);
  }

  /** Whether a wall on this square stops this side for good (its own fence, thorns). */
  private shut(cell: number, side: FieldSide): boolean {
    const b = this.blocks[cell] as number;
    if (b === barrier.none) return false;
    if (b === barrier.thorns) return true;
    return side === "attacker" ? b === barrier.attackerWall : b === barrier.defenderWall;
  }

  /** A standing wall or gate of the enemy: has to be broken first. */
  enemyWall(cell: number, side: FieldSide): FieldStructure | null {
    const b = this.blocks[cell] as number;
    const hostile =
      side === "attacker"
        ? b === barrier.defenderWall || b === barrier.defenderGate
        : b === barrier.attackerWall || b === barrier.attackerGate;
    if (!hostile) return null;
    const wall = this.battle.structures[this.wallAt.get(cell) as number];
    return wall && standing(wall) ? wall : null;
  }

  /** The moat of the enemy a squad wades through. */
  enemyMoat(s: Squad): FieldStructure | null {
    const moat = this.battle.structures[this.moatAt.get(cellAt(this.grid, s)) ?? -1];
    return moat && moat.side !== s.side ? moat : null;
  }

  walkable(cell: number, s: Squad): boolean {
    return !solid(this.grid, cell, this.swims(s)) && !this.shut(cell, s.side);
  }

  /** Price of a square for the way-finder: streets are quick, parks slow, enemies and walls dear. */
  cost(s: Squad, target: Squad | null): (cell: number) => number {
    const { grid, blocks, moat } = this;
    const danger = this.danger[s.side];
    const { lane } = this.context.rules.move;
    const lanes = this.lanes[s.side];
    const own = this.taken.get(s);
    const room = this.swims(s) ? grid.swim : grid.room;
    const water = div(10000, this.context.rules.move.water);
    const goalCell = target ? cellAt(grid, target) : -1;
    const [gx, gy] = [goalCell % grid.n, div(goalCell, grid.n)];
    return (c) => {
      const space = room[c] as number;
      if (space === 0 || this.shut(c, s.side)) return Infinity;
      const kind = grid.ground[c] as number;
      let price = kind === ground.street || kind === ground.bridge ? 80 : kind === ground.park ? 133 : 100;
      if (kind === ground.water) price = water;
      if (space === 1) price += kind === ground.bridge ? 0 : 70;
      else if (space === 2) price += kind === ground.bridge ? 0 : 20;
      const friends = (lanes[c] as number) - (own?.has(c) ? 1 : 0);
      if (friends > 0) price += lane.price * Math.min(friends, lane.most);
      if (moat[c]) price += 100;
      if (blocks[c] && this.enemyWall(c, s.side))
        price += blocks[c] === barrier.attackerWall || blocks[c] === barrier.defenderWall ? 1100 : 700;
      if (danger[c]) {
        // Do not run through the enemy's hands on the way to someone else.
        const near = target ? Math.abs((c % grid.n) - gx) < 9 && Math.abs(div(c, grid.n) - gy) < 9 : false;
        if (!near) price += 260;
      }
      return price;
    };
  }

  /** Two squads that can reach each other hand to hand. */
  touch(a: Squad, b: Squad): boolean {
    if (a.side === b.side || !onField(a) || !onField(b)) return false;
    if (distance(a, b) > this.context.rules.body.contact) return false;
    // Those in the air are only reached when they come down to fight.
    for (const [up, other] of [
      [a, b],
      [b, a],
    ] as const) {
      if (!this.troop(up).traits.includes("flies") || this.troop(other).traits.includes("flies")) continue;
      const comes = up.fighting === other.id || up.chasing === other.id;
      const idle = !up.moving && up.order.kind !== "move" && up.order.kind !== "retreat";
      if (!comes && !idle) return false;
    }
    const key = a.id < b.id ? `${a.id} ${b.id}` : `${b.id} ${a.id}`;
    const known = this.touching.get(key);
    if (known !== undefined) return known;
    const swims = this.swims(a) || this.swims(b);
    const free = lineIsFree(this.grid, a, b, (c) => !solid(this.grid, c, swims) && !this.blocks[c]);
    this.touching.set(key, free);
    return free;
  }

  /** No wall in between: those behind a fence do not run out through the gate to meet the enemy. */
  open(s: Squad, e: Squad): boolean {
    return this.troop(s).traits.includes("flies") || lineIsFree(this.grid, s, e, (c) => !this.blocks[c]);
  }

  forget(): void {
    this.touching.clear();
  }

  /** Whether a shot gets there: houses and fog hide, those in the air are seen over roofs. */
  clearShot(from: Point, to: Squad, high: boolean): boolean {
    for (const z of this.battle.zones) {
      if (z.kind !== "fog") continue;
      if (distance(z.at, from) <= z.size || distance(z.at, to) <= z.size) return false;
      const near = closestOn({ a: from, b: to }, z.at);
      if (distance(near, z.at) <= z.size) return false;
    }
    if (high || this.troop(to).traits.includes("flies")) return true;
    return sees(this.grid, from, to);
  }

  /** Hidden in a park until it strikes or someone comes close. */
  hidden(s: Squad, from: Point): boolean {
    return (
      this.troop(s).traits.includes("stalker") &&
      s.fighting === null &&
      this.grid.ground[cellAt(this.grid, s)] === ground.park &&
      distance(s, from) > 2500
    );
  }
}

/** From which side a blow lands on a squad that looks along `dir`. */
export function sideOfBlow(target: Squad, from: Point): "front" | "flank" | "rear" {
  const gap = facingGap(target.dir, facing(from.x - target.x, from.y - target.y));
  return gap <= 3 ? "front" : gap <= 5 ? "flank" : "rear";
}

/** Attack against defense, in percent: the card formula. */
export function matchup(power: number, defense: number, rules: FieldRules): number {
  const { damage: d } = rules;
  const gap = power - defense;
  return gap >= 0
    ? Math.min(d.maxMultiplier, 100 + gap * d.bonusPerPoint)
    : Math.max(d.minMultiplier, 100 + gap * d.penaltyPerPoint);
}

/** Plays one tick. Changes the battle in place and tells what happened. */
export function stepField(battle: FieldBattle, grid: FieldGrid, context: FieldContext): FieldEvent[] {
  if (battle.phase === "over") return [];
  battle.phase = "fight";
  const { rules } = context;
  const events: FieldEvent[] = [];
  const rng = createRng(battle.rng);
  battle.tick++;
  const now = battle.tick;

  // 1. Orders given before this tick begin to work.
  const casts = battle.waiting.filter((w) => w.order.type === "cast" || w.order.type === "skill");
  for (const { order } of battle.waiting) {
    if (order.type === "cast" || order.type === "skill") continue;
    applyOrder(battle, order, rules);
    if (order.type === "rally") for (const id of order.squads) events.push({ type: "rallied", squad: id });
  }
  battle.waiting = [];
  for (const side of fieldSides) {
    const own = battle.sides[side];
    if (now % rules.command.ticksPerPoint === 0) own.points = Math.min(own.cap, own.points + 1);
    if (now % rules.mana.ticksPerPoint === 0) own.mana = Math.min(rules.mana.cap, own.mana + 1);
  }

  // 2. Spells, auras and lasting effects.
  const wounds = new Map<Squad, number>();
  const hurt = (s: Squad, amount: number) => wounds.set(s, (wounds.get(s) ?? 0) + amount);
  const shock = new Map<Squad, number>();
  const shake = (s: Squad, amount: number) => shock.set(s, (shock.get(s) ?? 0) + amount);
  /** Blows that skills strike in this tick, by squad: whom, and how hard. */
  const blows: SkillBlow[] = [];
  for (const { side, order } of casts) {
    if (order.type === "cast") castSpell(battle, side, order, rules, events);
    else if (order.type === "skill")
      for (const id of order.squads) {
        const used = useSkill(battle, id, order.target, context);
        if (!used) continue;
        const { squad, skill, foes, foe } = used;
        events.push({
          type: "skill",
          squad: id,
          skill: context.troops[squad.troop]?.skill ?? "",
          foe: foe?.id ?? null,
        });
        if (skill.mend) heal(squad, context.troops[squad.troop] as Troop, pct(squad.maxHp, skill.mend));
        for (const f of foes) {
          if (skill.blow) blows.push({ from: squad, to: f, percent: skill.blow });
          if (skill.fright && !(context.troops[f.troop] as Troop).traits.includes("fearless"))
            shake(f, skill.fright * 100);
        }
      }
  }
  lasting(battle, grid, context, events, hurt);
  battle.zones = battle.zones.filter((z) => z.until >= now);

  // 3. Everyone decides on the same picture of the field.
  const view = new Snapshot(battle, grid, context);
  conditions(battle, view, events);
  const goals = decide(battle, view);
  for (const s of battle.squads) s.chasing = goals.get(s)?.target?.id ?? null;

  // 4. Movement, in four small steps so that nobody runs through anybody.
  const wasFighting = new Map(battle.squads.map((s) => [s, s.fighting]));
  march(battle, view, goals, hurt, events);
  const busy = new Set(battle.squads.flatMap((s) => (s.breaking ? [s.breaking] : [])));
  for (const t of battle.structures) if (busy.has(t.id)) worked(t, 1);
  for (const s of battle.squads) {
    const moat = onField(s) && !view.troop(s).traits.includes("flies") ? view.enemyMoat(s) : null;
    if (moat) worked(moat, 1);
  }

  // 5. Blows and shots, all counted before anyone falls.
  fight(battle, view, rng, wasFighting, blows, hurt, shake, events);

  // 6. Losses, spirit, flight.
  spirit(battle, view, wounds, shock, events);

  // 7. The end?
  finish(battle, rules, events);
  battle.rng = rng.state();
  return events;
}

function castSpell(
  battle: FieldBattle,
  side: FieldSide,
  order: Extract<FieldBattle["waiting"][number]["order"], { type: "cast" }>,
  rules: FieldRules,
  events: FieldEvent[],
): void {
  const spell = rules.spells[order.spell];
  if (!spell) return;
  const until = battle.tick + spell.ticks - 1;
  if (order.spell === "fire-rain" || order.spell === "fog" || order.spell === "thorn-wall") {
    if (!order.at) return;
    let at = order.at;
    let to: Point | null = null;
    if (order.spell === "thorn-wall") {
      const dir = order.to ? facing(order.to.x - at.x, order.to.y - at.y) : 4;
      to = ahead(at, dir, spell.size);
      at = ahead(at, dir, -spell.size);
    }
    battle.zones.push({ kind: order.spell, side, at, to, size: spell.size, until, power: spell.power });
    events.push({ type: "cast", side, spell: order.spell, at: order.at, squad: null });
    return;
  }
  const add = (s: Squad, kind: Squad["effects"][number]["kind"]) => {
    s.effects = s.effects.filter((e) => e.kind !== kind);
    s.effects.push({ kind, until, power: spell.power });
  };
  if (order.spell === "rally-call") {
    const heroes = battle.squads.filter(
      (s) => s.side === side && s.hero && inLine(s) && knowsSpell(s.hero, "rally-call"),
    );
    for (const s of battle.squads) {
      if (s.side === side && inLine(s) && heroes.some((h) => distance(h, s) <= spell.size)) add(s, "rally-call");
    }
    const hero = heroes[0];
    events.push({ type: "cast", side, spell: order.spell, at: hero ? { x: hero.x, y: hero.y } : null, squad: null });
    return;
  }
  const squad = battle.squads.find((s) => s.id === order.squad);
  if (!squad || !onField(squad)) return;
  add(squad, order.spell);
  events.push({ type: "cast", side, spell: order.spell, at: { x: squad.x, y: squad.y }, squad: squad.id });
}

/** Healing closes wounds and brings back the fallen of this battle, never more than half of the losses at once. */
function heal(s: Squad, troop: Troop, amount: number): void {
  const ceiling = s.hp + div(s.maxHp - s.hp, 2);
  s.hp = Math.min(ceiling, s.hp + amount, troop.count * troop.hp * 100);
}

function lasting(
  battle: FieldBattle,
  grid: FieldGrid,
  { rules, troops }: FieldContext,
  events: FieldEvent[],
  hurt: (s: Squad, amount: number) => void,
): void {
  void grid;
  for (const s of battle.squads) {
    if (!onField(s)) continue;
    s.effects = s.effects.filter((e) => e.until >= battle.tick);
    const mend = effectOf(s, "regrowth");
    if (mend) heal(s, troops[s.troop] as Troop, pct(s.maxHp, mend.power));
    if ((troops[s.troop] as Troop).traits.includes("regrows"))
      heal(s, troops[s.troop] as Troop, div(s.maxHp * rules.damage.regrows, 1000));
  }
  for (const z of battle.zones) {
    if (z.kind !== "fire-rain" || z.until < battle.tick) continue;
    for (const s of battle.squads) {
      if (!onField(s) || distance(s, z.at) > z.size) continue;
      const troop = troops[s.troop] as Troop;
      const before = fightersOf(s, troop);
      const amount = scorch(s, troop, z.power);
      hurt(s, amount);
      events.push({
        type: "hit",
        from: "",
        to: s.id,
        how: "fire",
        kills: Math.min(before, div(amount, troop.hp * 100)),
      });
    }
  }
  for (const healer of battle.squads) {
    if (!inLine(healer) || healer.fighting || !(troops[healer.troop] as Troop).traits.includes("mender")) continue;
    let worst: Squad | null = null;
    let share = 95;
    for (const s of battle.squads) {
      if (s.side !== healer.side || !inLine(s) || distance(s, healer) > rules.range.magic) continue;
      const left = div(s.hp * 100, s.maxHp);
      if (left < share) {
        share = left;
        worst = s;
      }
    }
    if (worst) heal(worst, troops[worst.troop] as Troop, pct(worst.maxHp, 1));
  }
}

function conditions(battle: FieldBattle, view: Snapshot, events: FieldEvent[]): void {
  const { rules } = view.context;
  for (const s of battle.squads) {
    const c = s.condition;
    if (!c || !inLine(s)) continue;
    if (c.when === "morale-low") {
      if (s.morale > rules.conditions.moraleLow * 100) continue;
      const home = view.grid.map.zones[s.side];
      s.order = { kind: "retreat", path: [{ x: home.x, y: home.y }] };
    } else {
      let best: Squad | null = null;
      let near = rules.conditions.enemyNear + 1;
      for (const e of battle.squads) {
        if (e.side === s.side || !inLine(e)) continue;
        const d = distance(s, e);
        if (d < near) {
          near = d;
          best = e;
        }
      }
      if (!best) continue;
      s.order = { kind: "attack", target: best.id };
    }
    s.condition = null;
    s.way = [];
    s.wayTo = null;
    events.push({ type: "condition", squad: s.id, when: c.when });
  }
}

/** A blow of a skill that lands in this tick. */
interface SkillBlow {
  from: Squad;
  to: Squad;
  percent: number;
}

interface Goal {
  /** Where to walk; null = stand. */
  to: Point | null;
  /** Whom it goes for. */
  target: Squad | null;
  /** Whom it shoots at from where it stands. */
  shoot: Squad | null;
  /** Leaving a fight on purpose or in fear. */
  leaving: boolean;
  /** Got ahead of its army: walks slowly so that the blow lands together. */
  early: boolean;
}

/** Its enemy is no more: the squad stays where it has won, it does not walk back to where it once stood. */
const done = (s: Squad) => {
  s.order = { kind: "none" };
  s.post = { x: s.x, y: s.y };
};

/**
 * Whoever was sent somewhere stays there: a squad led out of a fight does not run back into it by itself, one that
 * has marched to a place defends it. Only a new word sends them on.
 */
const arrive = (s: Squad) => {
  s.post = { x: s.x, y: s.y };
  if (s.order.kind === "retreat") s.order = { kind: "hold" };
  else {
    s.order = { kind: "none" };
    if (s.stance === "attack") s.stance = "defend";
  }
};

/** How dangerous a squad is, for those who like to beat the strong first. */
const threatOf = (s: Squad, troop: Troop) => fightersOf(s, troop) * troop.power;

function decide(battle: FieldBattle, view: Snapshot): Map<Squad, Goal> {
  const { rules } = view.context;
  const goals = new Map<Squad, Goal>();
  const line = battle.squads.filter(inLine);
  const chased = new Map<string, number>();
  for (const s of line) if (s.fighting) chased.set(s.fighting, (chased.get(s.fighting) ?? 0) + 1);
  for (const s of battle.squads) {
    if (!onField(s)) continue;
    const goal: Goal = { to: null, target: null, shoot: null, leaving: false, early: false };
    goals.set(s, goal);
    const troop = view.troop(s);
    if (s.status === "fleeing") {
      goal.to = exitOf(view.grid, s);
      goal.leaving = true;
      continue;
    }
    if (s.order.kind === "move" || s.order.kind === "retreat") {
      const next = s.order.path[0];
      if (next) {
        goal.to = next;
        goal.leaving = s.order.kind === "retreat";
        continue;
      }
      arrive(s);
    }
    const enemies = line.filter((e) => e.side !== s.side);
    let wanted: Squad | null = null;
    if (s.order.kind === "attack") {
      const id = s.order.target;
      wanted = battle.squads.find((e) => e.id === id && onField(e)) ?? null;
      if (!wanted) done(s);
    }
    const shoots = shootsAfar(troop);
    const reach = reachOf(troop, rules);
    if (shoots && s.stance !== "hold-fire") {
      goal.shoot = pickShot(s, wanted, battle, view);
      // Guns that have a wall or a tower before them stand and shoot.
      if (!s.fighting && !wanted && pickWall(s, battle, view)) continue;
    }
    if (s.fighting) {
      goal.target = battle.squads.find((e) => e.id === s.fighting) ?? null;
      continue;
    }
    if (wanted) {
      goal.target = wanted;
      if (shoots && goal.shoot === wanted) continue;
      goal.to = shoots ? wanted : besides(s, wanted, battle, view, true);
      if (shoots && goal.shoot && distance(s, wanted) < reach) goal.to = null;
      continue;
    }
    if (s.order.kind === "hold" || s.stance === "hold-fire") continue;
    if (goal.shoot) continue;
    const foe = pickFoe(s, troop, enemies, chased, view);
    if (s.stance === "attack") {
      if (!foe) continue;
      chased.set(foe.id, (chased.get(foe.id) ?? 0) + 1);
      goal.target = foe;
      goal.to = shoots ? foe : besides(s, foe, battle, view);
      continue;
    }
    // Defenders meet whoever comes close, then go back to their post.
    if (foe && !shoots && distance(foe, s.post) <= rules.conditions.enemyNear && view.open(s, foe)) {
      chased.set(foe.id, (chased.get(foe.id) ?? 0) + 1);
      goal.target = foe;
      goal.to = besides(s, foe, battle, view);
      continue;
    }
    // Under fire nobody stands and waits to be shot: they go for the shooter, or out of its reach.
    const bow = shooterAt(s, line);
    if (bow) {
      if (shoots || boldEnough(s, bow, line)) {
        chased.set(bow.id, (chased.get(bow.id) ?? 0) + 1);
        goal.target = bow;
        goal.to = shoots ? bow : besides(s, bow, battle, view);
      } else goal.to = outOfReach(s, bow, view);
      continue;
    }
    if (distance(s, s.post) > 500) goal.to = s.post;
  }
  advance(battle, view, line);
  if (battle.siege) gather(battle, view, goals);
  keepStep(view, goals);
  return goals;
}

/** The closest enemy that shoots at a squad. */
function shooterAt(s: Squad, line: readonly Squad[]): Squad | null {
  let best: Squad | null = null;
  for (const e of line) {
    if (e.side === s.side || e.shooting !== s.id) continue;
    if (!best || distance(s, e) < distance(s, best)) best = e;
  }
  return best;
}

/** Whether a shooter can be reached by these: not when more of its friends stand around it than go along. */
function boldEnough(s: Squad, bow: Squad, line: readonly Squad[]): boolean {
  const near = 3000;
  const guards = line.filter((e) => e !== bow && e.side === bow.side && !e.fighting && distance(e, bow) <= near);
  const mates = line.filter((m) => m.side === s.side && !m.fighting && distance(m, s) <= near);
  return guards.length <= mates.length;
}

/** A place straight away from a shooter, a little further than it shoots; null when there is nowhere to go. */
function outOfReach(s: Squad, bow: Squad, view: Snapshot): Point | null {
  const reach = reachOf(view.troop(bow), view.context.rules) + 800;
  const gone = distance(s, bow);
  if (gone === 0) return null;
  const { size } = view.grid.map;
  const at = (from: number, to: number) => clamp(from + div((from - to) * (reach - gone), gone), 100, size - 100);
  const p = { x: at(s.x, bow.x), y: at(s.y, bow.y) };
  return view.troop(s).traits.includes("flies") ? p : nearestFree(view.grid, p, (c) => view.walkable(c, s), 12);
}

/** Before a storm the army draws up out of bowshot of the towers; nobody goes for the walls alone. */
function gather(battle: FieldBattle, view: Snapshot, goals: ReadonlyMap<Squad, Goal>): void {
  const { near, share, patience } = view.context.rules.structures.storm;
  if (battle.tick >= patience) return;
  const castle = battle.structures.filter((t) => t.side === "defender" && standing(t) && t.kind !== "trap");
  if (castle.length === 0) return;
  const gapOf = (s: Squad) => castle.reduce((m, t) => Math.min(m, distance(s, closestOn(t, s))), Infinity);
  const storm = battle.squads
    .filter((s) => s.side === "attacker" && inLine(s))
    .map((s) => ({ s, gap: gapOf(s), slow: view.troop(s).speed < 3 }));
  const ready = storm.filter((q) => q.gap <= near + (q.slow ? 2500 : 1500)).length;
  if (ready * 100 >= storm.length * share) return;
  for (const { s, gap } of storm) {
    const goal = goals.get(s);
    if (!goal || s.order.kind !== "none" || s.stance !== "attack" || s.fighting || gap > near) continue;
    // Somebody who came out to meet them is fair game.
    if (goal.target && gapOf(goal.target) > 1500 && view.open(s, goal.target) && distance(s, goal.target) < 5000)
      continue;
    goal.to = null;
  }
}

/** An army that attacks on its own goes as one: riders and wolves do not run a minute ahead of the foot. */
function keepStep(view: Snapshot, goals: ReadonlyMap<Squad, Goal>): void {
  const { early } = view.context.rules.move;
  for (const side of fieldSides) {
    const going: Array<{ goal: Goal; left: number }> = [];
    for (const [s, goal] of goals) {
      if (s.side !== side || s.order.kind !== "none" || s.stance !== "attack" || s.status === "fleeing") continue;
      if (goal.to && goal.target && !s.fighting) going.push({ goal, left: distance(s, goal.target) });
    }
    if (going.length < 3) continue;
    const middle = going.map((g) => g.left).sort((a, b) => a - b)[div(going.length, 2)] as number;
    for (const g of going) g.goal.early = g.left > early.free && g.left < middle - early.lead;
  }
}

/** A careful army lets the enemy come. If nobody does, it walks forward together until they meet; besieged ones wait. */
function advance(battle: FieldBattle, view: Snapshot, line: readonly Squad[]): void {
  for (const side of fieldSides) {
    if ((battle.siege && side === "defender") || battle.tick < view.context.rules.move.wait) continue;
    const own = line.filter((s) => s.side === side && s.stance === "defend" && s.order.kind === "none");
    const foes = line.filter((s) => s.side !== side);
    if (own.length === 0 || foes.length === 0) continue;
    const meet = own.some((s) => s.fighting || s.shooting || foes.some((f) => distance(s, f) < 7000));
    // Both careful sides would wait forever, so patience ends after a while.
    if (meet && battle.tick < 60) continue;
    const pace = own.reduce((m, s) => Math.min(m, view.context.rules.move.base + view.troop(s).speed * 100), 1500);
    const middleOf = (list: readonly Squad[]): Point => ({
      x: div(
        list.reduce((n, s) => n + s.x, 0),
        list.length,
      ),
      y: div(
        list.reduce((n, s) => n + s.y, 0),
        list.length,
      ),
    });
    const from = middleOf(own);
    const to = middleOf(foes);
    const d = Math.max(1, distance(from, to));
    if (d < 2500) continue;
    for (const s of own) {
      if (s.fighting) continue;
      const next = { x: s.post.x + div((to.x - from.x) * pace, d), y: s.post.y + div((to.y - from.y) * pace, d) };
      // The post must not run away from a squad that is stuck behind a house.
      if (distance(s, next) < 6000) s.post = next;
    }
  }
}

function exitOf(grid: FieldGrid, s: Squad): Point {
  const zone = grid.map.zones[s.side];
  const back = (zone.facing + 8) % 16;
  const p = ahead({ x: zone.x, y: zone.y }, back, grid.map.size);
  return { x: clamp(p.x, 100, grid.map.size - 100), y: clamp(p.y, 100, grid.map.size - 100) };
}

/** How far a squad shoots, centimetres. */
export const reachOf = (troop: Troop, rules: FieldRules): number =>
  troop.shot?.range ?? (troop.attack === "magic-area" ? rules.range.magic : rules.range.bow);

function pickShot(s: Squad, wanted: Squad | null, battle: FieldBattle, view: Snapshot): Squad | null {
  const troop = view.troop(s);
  const { traits, shot } = troop;
  const reach = reachOf(troop, view.context.rules);
  const high = traits.includes("flies") || (shot?.high ?? false);
  const ok = (e: Squad) => {
    const d = distance(s, e);
    return d <= reach && d >= (shot?.least ?? 0) && !view.hidden(e, s) && view.clearShot(s, e, high);
  };
  if (wanted && ok(wanted)) return wanted;
  let best: Squad | null = null;
  let least = Infinity;
  const focus = battle.sides[s.side].doctrine === "focus-strongest";
  for (const e of battle.squads) {
    if (e.side === s.side || !inLine(e)) continue;
    const other = view.troop(e);
    let score = distance(s, e) + (traits.includes("armour-piercing") ? 0 : other.defense * 150);
    if (e.id === s.shooting) score -= 900;
    if (focus) score -= threatOf(e, other) * 12;
    score -= suits(troop, other) * 2000;
    // A shot that falls on a crowd is meant for a crowd.
    if (shot?.radius)
      score -=
        battle.squads.filter((o) => o !== e && o.side === e.side && inLine(o) && distance(o, e) <= shot.radius).length *
        2500;
    if (score < least && ok(e)) {
      least = score;
      best = e;
    }
  }
  return best;
}

/** Whether somebody is made to fight such an enemy: 1 for yes, 0 for no. */
export const suits = ({ traits }: Troop, foe: Troop): number =>
  (traits.includes("anti-large") && isLarge(foe)) ||
  (traits.includes("anti-air") && foe.traits.includes("flies")) ||
  (traits.includes("anti-infantry") && !isLarge(foe) && !foe.traits.includes("flies"))
    ? 1
    : 0;

/**
 * What guns shoot at before a castle: towers that could answer, then a gate or a fence until there is a breach.
 * Null when they have nothing to do with walls.
 */
function pickWall(s: Squad, battle: FieldBattle, view: Snapshot): FieldStructure | null {
  const { shot } = view.troop(s);
  if (!shot || shot.walls === 0) return null;
  const theirs = battle.structures.filter((t) => t.side !== s.side);
  const breach = theirs.some((t) => isWall(t) && !standing(t));
  let best: FieldStructure | null = null;
  let least = Infinity;
  for (const t of theirs) {
    if (!standing(t) || t.kind === "moat" || t.kind === "trap" || (isWall(t) && breach)) continue;
    const at = closestOn(t, s);
    const d = distance(s, at);
    if (d > shot.range || d < shot.least || !(shot.high || sees(view.grid, s, at))) continue;
    const score = d + (t.kind === "gate" ? 6000 : t.kind === "fence" ? 9000 : 0) - (t.id === s.shelling ? 3000 : 0);
    if (score < least) {
      least = score;
      best = t;
    }
  }
  return best;
}

/** Whom a squad goes for by itself: near ones, weak spots of its kind, and not all after the same one. */
function pickFoe(
  s: Squad,
  troop: Troop,
  enemies: readonly Squad[],
  chased: ReadonlyMap<string, number>,
  view: Snapshot,
): Squad | null {
  const doctrine = view.battle.sides[s.side].doctrine;
  let best: Squad | null = null;
  let least = Infinity;
  const quick = troop.class === "cavalry" || troop.class === "flyer" || troop.attack === "assassin";
  for (const e of enemies) {
    if (view.hidden(e, s)) continue;
    const other = view.troop(e);
    let score = distance(s, e) + (chased.get(e.id) ?? 0) * 1600;
    if (quick && isSoft(other)) score -= 3500;
    if (quick && other.traits.includes("brace")) score += 3000;
    if (quick && e.fighting) score -= 2500;
    score -= suits(troop, other) * 1500;
    if (other.traits.includes("flies") && !troop.traits.includes("flies") && !e.fighting) score += 2500;
    if (doctrine === "focus-strongest") score -= threatOf(e, other) * 14;
    if (score < least) {
      least = score;
      best = e;
    }
  }
  return best;
}

/**
 * A free side of the target. Whoever was sent there by an order looks for its flank or its back, the quick ones most
 * of all; those who go by themselves take what is nearest.
 */
function besides(s: Squad, target: Squad, battle: FieldBattle, view: Snapshot, sent = false): Point {
  const { contact } = view.context.rules.body;
  const reach = pct(contact, 85);
  const troop = view.troop(s);
  if (distance(s, target) <= contact) return target;
  const quick = troop.class === "cavalry" || troop.class === "flyer";
  const sneaky = !sent ? 0 : troop.attack === "assassin" ? 2600 : quick ? 1400 : 700;
  const flies = troop.traits.includes("flies");
  let best: Point = target;
  let least = Infinity;
  for (let d = 0; d < 16; d += 2) {
    const p = ahead(target, d, reach);
    if (!flies && !view.walkable(cellAt(view.grid, p), s)) continue;
    let score = distance(s, p);
    const gap = facingGap(target.dir, d);
    if (gap > 5) score -= sneaky;
    else if (gap > 3) score -= div(sneaky * 2, 3);
    for (const o of battle.squads) {
      if (o !== s && o.side === s.side && inLine(o) && distance(o, p) < 800) score += 3000;
    }
    if (score < least) {
      least = score;
      best = p;
    }
  }
  return best;
}

function march(
  battle: FieldBattle,
  view: Snapshot,
  goals: Map<Squad, Goal>,
  hurt: (s: Squad, amount: number) => void,
  events: FieldEvent[],
): void {
  const { rules } = view.context;
  const { grid } = view;
  const steps = 4;
  const speed = new Map<Squad, number>();
  const began = new Map<Squad, Point>();
  for (const s of battle.squads) {
    const goal = goals.get(s);
    s.breaking = null;
    if (!goal) continue;
    began.set(s, { x: s.x, y: s.y });
    const troop = view.troop(s);
    let pace = rules.move.base + (troop.speed + (s.band?.drill.speed ?? 0)) * 100;
    if (s.status === "fleeing") pace = pct(pace, rules.move.fleeing);
    else if (goal.early) pace = pct(pace, rules.move.early.pace);
    if (s.status === "line") pace = pct(pace, 100 + view.gift(s, "faster"));
    pace = pct(pct(pace, 100 + effectPower(s, "faster")), 100 - Math.min(100, effectPower(s, "slower")));
    speed.set(s, pace);
    if (goal.to) route(s, goal, troop, view);
    else s.way = [];
  }
  const held = new Set<Squad>();
  for (let k = 0; k < steps; k++) {
    view.forget();
    const next = new Map<Squad, Point>();
    for (const s of battle.squads) {
      const goal = goals.get(s);
      if (!goal?.to || s.way.length === 0) continue;
      const troop = view.troop(s);
      const flies = troop.traits.includes("flies");
      // Whoever is grabbed by an enemy stops and fights, unless told to break away.
      if (!goal.leaving) {
        const foe = battle.squads.find((e) => view.touch(s, e) && (inLine(e) || goal.target === e));
        if (foe) {
          held.add(s);
          continue;
        }
      }
      const here = cellAt(grid, s);
      const kind = grid.ground[here];
      let length = div(speed.get(s) as number, steps);
      if (!flies) {
        if (kind === ground.street || kind === ground.bridge) length = pct(length, rules.move.street);
        else if (kind === ground.park) length = pct(length, rules.move.park);
        else if (kind === ground.water) length = pct(length, rules.move.water);
        if (view.moat[here]) length = pct(length, rules.move.moat);
      }
      const to = s.way[0] as Point;
      let p = towards2(s, to, length);
      if (!flies) {
        const blocked = blockedBy(s, p, battle, view);
        if (blocked === "wait") continue;
        if (blocked === "crowd") p = towards2(s, to, pct(length, rules.move.crowd));
        const cell = cellAt(grid, p);
        const wall = view.enemyWall(cell, s.side);
        if (wall && s.status !== "fleeing") {
          s.breaking = wall.id;
          continue;
        }
        if (!view.walkable(cell, s)) {
          // Cut a corner too close: go round by the middle of a free square.
          const free = nearestFree(grid, p, (c) => view.walkable(c, s), 3);
          if (!free) continue;
          p = towards2(s, free, length);
          if (!view.walkable(cellAt(grid, p), s)) p = free;
        }
      }
      next.set(s, p);
    }
    for (const [s, p] of next) {
      s.dir = turnTo(s.dir, facing(p.x - s.x, p.y - s.y), 2);
      s.x = p.x;
      s.y = p.y;
      while (s.way.length > 0 && distance(s, s.way[0] as Point) < 120) s.way.shift();
    }
  }
  for (const s of battle.squads) {
    const from = began.get(s);
    if (!from) continue;
    const went = distance(from, s);
    s.moving = went > 60;
    if (s.moving) s.runUp += went;
    else s.runUp = 0;
    if ((s.order.kind === "move" || s.order.kind === "retreat") && s.order.path[0]) {
      const at = s.order.path[0];
      if (distance(s, at) < 400 || (s.way.length === 0 && !held.has(s) && s.wayTo !== null)) {
        s.order.path.shift();
        s.wayTo = null;
        if (s.order.path.length === 0) arrive(s);
      }
    }
    if (s.moving && !view.troop(s).traits.includes("flies")) springTraps(battle, s, view, hurt, events);
  }
  settle(battle, view);
}

const towards2 = (a: Point, b: Point, length: number): Point => {
  const d = distance(a, b);
  if (d <= length || d === 0) return { x: b.x, y: b.y };
  return { x: a.x + div((b.x - a.x) * length, d), y: a.y + div((b.y - a.y) * length, d) };
};

/** Finds the way anew when the goal has moved, the old way is stale, or there is none. */
function route(s: Squad, goal: Goal, troop: Troop, view: Snapshot): void {
  const to = goal.to as Point;
  const tick = view.battle.tick;
  if (troop.traits.includes("flies")) {
    s.way = [{ x: to.x, y: to.y }];
    s.wayTo = { x: to.x, y: to.y };
    return;
  }
  const near = distance(s, to);
  const drift = s.wayTo ? distance(s.wayTo, to) : Infinity;
  const age = tick - s.wayTick;
  if (s.way.length > 0 && drift < Math.max(300, div(near, 5)) && age < 12) return;
  // Everybody looks for a way at a different tick, so no tick is much heavier than the others.
  const free = (c: number) => view.walkable(c, s);
  const clear = near < 2600 && lineIsFree(view.grid, s, to, (c) => free(c) && !view.enemyWall(c, s.side));
  // Someone over the water: walk to the shore below them.
  const aim = nearestFree(view.grid, to, free);
  if (clear) s.way = [{ x: to.x, y: to.y }];
  else s.way = (aim && findWay(view.grid, s, aim, view.cost(s, goal.target))) || [];
  s.wayTo = { x: to.x, y: to.y };
  s.wayTick = tick;
  view.takeLane(s);
}

/** Friends in the way: pass a marching one slowly, queue behind a fighting one, never overtake on a bridge. */
function blockedBy(s: Squad, p: Point, battle: FieldBattle, view: Snapshot): "wait" | "crowd" | null {
  const { gap } = view.context.rules.body;
  const bridge = view.grid.ground[cellAt(view.grid, p)] === ground.bridge;
  let crowd = false;
  for (const o of battle.squads) {
    if (o === s || o.side !== s.side || !onField(o)) continue;
    if (view.troop(o).traits.includes("flies")) continue;
    const then = distance(p, o);
    if (then >= gap || then >= distance(s, o)) continue;
    if (s.status === "fleeing" || o.status === "fleeing") continue;
    if (bridge && view.grid.ground[cellAt(view.grid, o)] === ground.bridge) return "wait";
    if (o.fighting && then < pct(gap, 45)) return "wait";
    crowd = true;
  }
  return crowd ? "crowd" : null;
}

const worked = (t: FieldStructure, by: number) => {
  t.work = (t.work ?? 0) + by;
};

function springTraps(
  battle: FieldBattle,
  s: Squad,
  view: Snapshot,
  hurt: (s: Squad, amount: number) => void,
  events: FieldEvent[],
): void {
  const rule = view.context.rules.structures.trap;
  for (const t of battle.structures) {
    if (t.kind !== "trap" || t.spent || t.side === s.side || distance(s, t.a) > rule.radius) continue;
    t.spent = true;
    hurt(s, rule.power * 100);
    const troop = view.troop(s);
    worked(t, Math.min(fightersOf(s, troop) * 100, div(rule.power * 100, troop.hp)));
    events.push({
      type: "hit",
      from: t.id,
      to: s.id,
      how: "trap",
      kills: Math.min(fightersOf(s, troop), div(rule.power, troop.hp)),
    });
  }
}

/** Friends that ended up on top of each other step apart. */
function settle(battle: FieldBattle, view: Snapshot): void {
  const { gap } = view.context.rules.body;
  const push = new Map<Squad, [number, number]>();
  const list = battle.squads.filter((s) => inLine(s));
  for (let i = 0; i < list.length; i++) {
    for (let k = i + 1; k < list.length; k++) {
      const a = list[i] as Squad;
      const b = list[k] as Squad;
      if (a.side !== b.side) continue;
      if (view.troop(a).traits.includes("flies") !== view.troop(b).traits.includes("flies")) continue;
      const d = distance(a, b);
      if (d >= pct(gap, 85)) continue;
      const by = Math.min(130, div(pct(gap, 85) - d, 2));
      // Exactly on one spot: part along the compass by their numbers.
      const [dx, dy] = d === 0 ? (compass[(i * 3) % 16] as readonly [number, number]) : [b.x - a.x, b.y - a.y];
      const len = d === 0 ? 1000 : d;
      for (const [s, sign] of [
        [a, -1],
        [b, 1],
      ] as const) {
        if (s.fighting || (s.moving && s.way.length > 0)) continue;
        const was = push.get(s) ?? [0, 0];
        push.set(s, [was[0] + div(dx * by * sign, len), was[1] + div(dy * by * sign, len)]);
      }
    }
  }
  for (const [s, [x, y]] of push) {
    const p = { x: s.x + x, y: s.y + y };
    if (
      view.troop(s).traits.includes("flies") ||
      (view.walkable(cellAt(view.grid, p), s) && !view.enemyWall(cellAt(view.grid, p), s.side))
    ) {
      s.x = p.x;
      s.y = p.y;
    }
  }
}

function fight(
  battle: FieldBattle,
  view: Snapshot,
  rng: Rng,
  wasFighting: ReadonlyMap<Squad, string | null>,
  skillBlows: readonly SkillBlow[],
  hurt: (s: Squad, amount: number) => void,
  shake: (s: Squad, amount: number) => void,
  events: FieldEvent[],
): void {
  const { rules } = view.context;
  const d = rules.damage;
  view.forget();
  // Whom everyone is locked with now: the old enemy first, then the ordered one, then the nearest.
  const pairs = new Map<Squad, Squad | null>();
  for (const s of battle.squads) {
    if (!onField(s)) continue;
    if (s.status === "fleeing" || s.order.kind === "retreat") {
      pairs.set(s, null);
      continue;
    }
    const near = battle.squads.filter((e) => view.touch(s, e));
    const old = near.find((e) => e.id === s.fighting && inLine(e));
    const wanted = near.find((e) => s.order.kind === "attack" && s.order.target === e.id);
    let foe = old ?? wanted ?? null;
    if (!foe) {
      let least = Infinity;
      for (const e of near) {
        const score = distance(s, e) + (inLine(e) ? 0 : 5000);
        if (score < least) {
          least = score;
          foe = e;
        }
      }
    }
    pairs.set(s, foe);
  }
  for (const [s, foe] of pairs) s.fighting = foe ? foe.id : null;

  const roll = () => 100 + rng.int(-d.spread, d.spread);
  const strike = (from: Squad, to: Squad, fighters: number, percent: number): number => {
    const a = view.troop(from);
    const b = view.troop(to);
    const skin = effectOf(to, "stone-skin");
    const call = effectOf(from, "rally-call");
    const worn = b.defense + (to.band?.drill.defense ?? 0) + (skin ? Math.max(2, pct(b.defense, skin.power)) : 0);
    const defense = a.traits.includes("armour-piercing") ? pct(worn, 100 - d.piercing) : worn;
    let amount = fighters * a.power * matchup(a.power, defense, rules);
    amount = pct(pct(amount, d.scale), percent);
    if (from.band?.drill.power) amount = pct(amount, 100 + from.band.drill.power);
    if (call) amount = pct(amount, 100 + call.power);
    if (from.zeal && from.zeal.blows > 0) amount = pct(amount, 100 + rules.command.zeal.percent);
    if (skin) amount = div(amount * 100, 100 + skin.power);
    amount = pct(pct(amount, 100 + view.gift(from, "harder")), 100 - view.gift(to, "tougher"));
    if (from.effects.length > 0)
      amount = pct(pct(amount, 100 + effectPower(from, "harder")), 100 - Math.min(90, effectPower(from, "weaker")));
    if (to.effects.length > 0)
      amount = pct(pct(amount, 100 - Math.min(90, effectPower(to, "tougher"))), 100 + effectPower(to, "softer"));
    if (a.traits.includes("anti-large") && isLarge(b)) amount = pct(amount, d.antiLarge);
    if (a.traits.includes("anti-air") && b.traits.includes("flies")) amount = pct(amount, d.antiAir);
    if (a.traits.includes("anti-infantry") && !isLarge(b) && !b.traits.includes("flies"))
      amount = pct(amount, d.antiInfantry);
    if (view.wet(to)) amount = pct(amount, d.inWater);
    return pct(amount, roll());
  };
  /** What shields and charms leave of a shot. */
  const shotAt = (to: Squad, from: Point, percent: number): number => {
    let left = pct(percent, 100 - Math.min(100, effectPower(to, "shotproof")));
    if (view.troop(to).traits.includes("shielded") && sideOfBlow(to, from) === "front") left = pct(left, d.shielded);
    return left;
  };
  const kills = (to: Squad, amount: number) =>
    div(amount + ((to.maxHp - to.hp) % (view.troop(to).hp * 100)), view.troop(to).hp * 100);

  for (const { from, to, percent } of skillBlows) {
    if (!inLine(from) || !onField(to)) continue;
    const [troop, other] = [view.troop(from), view.troop(to)];
    const alive = fightersOf(from, troop);
    const reach = troop.traits.includes("sweep") || shootsAfar(troop) ? alive : Math.min(alive, d.frontRanks);
    const amount = strike(from, to, reach, percent);
    hurt(to, amount);
    const fell = Math.min(fightersOf(to, other), kills(to, amount));
    from.kills += fell;
    if (from.deeds && other.class === "monster") from.deeds.monsters += fell;
    events.push({ type: "hit", from: from.id, to: to.id, how: "skill", kills: fell });
  }

  // Turns happen after the blows: whoever is counted first must not gain from it.
  const turned = new Map<Squad, number>();
  const struck = new Set<Squad>();
  for (const [s, foe] of pairs) {
    const troop = view.troop(s);
    const alive = fightersOf(s, troop);
    if (foe) {
      const side = foe.status === "fleeing" ? "rear" : sideOfBlow(foe, s);
      const other = view.troop(foe);
      const fresh = wasFighting.get(s) !== foe.id;
      const charges = fresh && troop.traits.includes("charge") && s.runUp >= rules.range.charge;
      const braced = charges && side === "front" && other.traits.includes("brace");
      let percent = shootsAfar(troop) ? d.rangedClose : 100;
      if (side === "flank") percent = pct(percent, d.flank);
      if (side === "rear") percent = pct(percent, d.rear);
      if (side !== "front" && troop.attack === "assassin") percent = pct(percent, d.assassinFlank);
      if (charges && !braced) percent = pct(percent, d.charge);
      const reach = troop.traits.includes("sweep") ? alive : Math.min(alive, d.frontRanks);
      const amount = strike(s, foe, reach, percent);
      struck.add(s);
      hurt(foe, amount);
      const fell = Math.min(fightersOf(foe, other), kills(foe, amount));
      s.kills += fell;
      if (s.deeds) {
        if (view.grid.ground[cellAt(view.grid, s)] === ground.bridge) s.deeds.bridge += 1;
        if (side !== "front") s.deeds.flank += 1;
        if (charges && !braced) s.deeds.charges += 1;
        if (other.class === "monster") s.deeds.monsters += fell;
      }
      events.push({ type: "hit", from: s.id, to: foe.id, how: "melee", kills: fell });
      const weight = side === "rear" ? rules.morale.rear - 100 : side === "flank" ? rules.morale.flank - 100 : 0;
      if (weight > 0) shake(foe, div(div(amount * 10000, foe.maxHp) * weight * rules.morale.perLoss, 10000));
      if (charges && !braced) shake(foe, rules.morale.charge * 100);
      if (braced) {
        const back = strike(foe, s, Math.min(fightersOf(foe, other), d.frontRanks), d.braceReturn);
        hurt(s, back);
        shake(s, rules.morale.charge * 100);
      }
      if (other.traits.includes("fear") && !troop.traits.includes("fearless") && !troop.traits.includes("fear")) {
        shake(s, rules.morale.fear);
      }
      if (fresh && (wasFighting.get(foe) !== s.id || charges)) {
        if (s.id < foe.id || pairs.get(foe) !== s || charges) {
          events.push({ type: "clash", a: s.id, b: foe.id, charge: charges, braced, side });
        }
      }
      // A squad turns towards the one it fights, but slowly: the back stays open for a while.
      if (fresh || !s.moving)
        turned.set(s, turnTo(s.dir, facing(foe.x - s.x, foe.y - s.y), fresh ? rules.move.turn : 1));
      s.runUp = 0;
      s.shooting = null;
      continue;
    }
    if (s.breaking) {
      const wall = battle.structures.find((w) => w.id === s.breaking);
      if (wall && standing(wall)) {
        const share = troop.traits.includes("breaker") ? rules.structures.siege.breaker : rules.structures.siege.usual;
        const reach = troop.traits.includes("sweep") ? alive : Math.min(alive, d.frontRanks);
        wall.hp -= pct(pct(reach * troop.power * 100, d.scale), share);
        const at = closestOn(wall, s);
        turned.set(s, turnTo(s.dir, facing(at.x - s.x, at.y - s.y), 4));
        if (wall.hp <= 0) {
          wall.hp = 0;
          for (const b of battle.squads) if (b.breaking === wall.id && b.deeds) b.deeds.breaches += 1;
          events.push({ type: "breach", structure: wall.id });
        }
      }
      continue;
    }
    if (s.shelling) s.shelling = null;
    const ready = shootsAfar(troop) && s.status === "line";
    if (!ready || s.stance === "hold-fire" || s.moving) {
      s.shooting = null;
      continue;
    }
    const magic = troop.attack === "magic-area";
    const { shot } = troop;
    /** Guns are loaded for a while; meanwhile they stay with whom they aim at. */
    const loaded = !shot || battle.tick - (s.shotAt ?? -shot.every) >= shot.every;
    const wanted = s.order.kind === "attack" ? s.order.target : null;
    const prey = battle.squads.find((e) => e.id === wanted && onField(e)) ?? null;
    const wall = prey ? null : pickWall(s, battle, view);
    if (wall) {
      s.shooting = null;
      s.shelling = wall.id;
      const at = closestOn(wall, s);
      turned.set(s, turnTo(s.dir, facing(at.x - s.x, at.y - s.y), rules.move.turn));
      if (!loaded) continue;
      s.shotAt = battle.tick;
      wall.hp = Math.max(0, wall.hp - pct(pct(alive * troop.power * 100, d.scale), shot?.walls ?? 0));
      events.push({ type: "shell", from: s.id, structure: wall.id });
      if (wall.hp === 0) {
        if (s.deeds) s.deeds.breaches += 1;
        events.push({ type: "breach", structure: wall.id });
      }
      continue;
    }
    const target = pickShot(s, prey, battle, view);
    s.shooting = target ? target.id : null;
    if (!target) continue;
    turned.set(s, turnTo(s.dir, facing(target.x - s.x, target.y - s.y), rules.move.turn));
    if (!loaded) continue;
    if (shot) s.shotAt = battle.tick;
    const radius = shot ? shot.radius : magic ? rules.range.magicRadius : 0;
    const victims =
      radius > 0
        ? battle.squads.filter((e) => e.side !== s.side && onField(e) && distance(e, target) <= radius)
        : [target];
    for (const e of victims) {
      let percent = e === target ? 100 : 60;
      const spot = cellAt(view.grid, e);
      const up = view.troop(e).traits.includes("flies");
      if (!magic && !up && view.grid.ground[spot] === ground.park) percent = pct(percent, d.rangedPark);
      if (!up && behindWall(e, s, battle)) percent = pct(percent, d.rangedCover);
      if (!magic) percent = shotAt(e, s, percent);
      const amount = strike(s, e, alive, percent);
      struck.add(s);
      hurt(e, amount);
      const fell = Math.min(fightersOf(e, view.troop(e)), kills(e, amount));
      s.kills += fell;
      if (s.deeds) {
        s.deeds.shot += fell;
        if (view.troop(e).class === "monster") s.deeds.monsters += fell;
      }
      events.push({ type: "hit", from: s.id, to: e.id, how: magic ? "magic" : shot ? "gun" : "ranged", kills: fell });
    }
  }
  for (const [s, dir] of turned) s.dir = dir;
  for (const s of struck) {
    if (!s.zeal || s.zeal.blows === 0) continue;
    s.zeal.blows -= 1;
    if (s.zeal.blows === 0) s.zeal.again = battle.tick + rules.command.zeal.rest;
  }
  towers(battle, view, rng, hurt, events);
}

/** A fence of its own between a squad and the shooter, close enough to duck behind. */
function behindWall(s: Squad, from: Point, battle: FieldBattle): boolean {
  return battle.structures.some((w) => {
    if (!isWall(w) || !standing(w) || w.side !== s.side) return false;
    const at = closestOn(w, s);
    return distance(at, s) < 1200 && distance(at, from) < distance(s, from);
  });
}

function towers(
  battle: FieldBattle,
  view: Snapshot,
  rng: Rng,
  hurt: (s: Squad, amount: number) => void,
  events: FieldEvent[],
): void {
  const { structures, damage } = view.context.rules;
  for (const t of battle.structures) {
    if (t.kind !== "archer-tower" && t.kind !== "cannon") continue;
    t.target = null;
    if (!standing(t)) continue;
    const rule = structures[t.kind];
    const foes = battle.squads.filter((s) => s.side !== t.side && onField(s));
    if (foes.some((s) => distance(s, t.a) < rule.silent)) continue;
    let best: Squad | null = null;
    let near = rule.range + 1;
    for (const s of foes) {
      const d = distance(s, t.a);
      // A shot from a tower goes over fences and low roofs, not over houses.
      if (d < near && !view.hidden(s, t.a) && view.clearShot(t.a, s, false)) {
        near = d;
        best = s;
      }
    }
    if (!best) continue;
    t.target = best.id;
    if (battle.tick % rule.every !== 0) continue;
    const wide = t.kind === "cannon" ? structures.cannon.radius : 0;
    for (const s of foes) {
      if (s !== best && (wide === 0 || distance(s, best) > wide)) continue;
      const troop = view.troop(s);
      const amount = pct(rule.power * 100, 100 + rng.int(-damage.spread, damage.spread));
      hurt(s, amount);
      worked(t, Math.min(fightersOf(s, troop) * 100, div(amount, troop.hp)));
      events.push({
        type: "hit",
        from: t.id,
        to: s.id,
        how: t.kind === "cannon" ? "cannon" : "tower",
        kills: Math.min(fightersOf(s, troop), div(amount, troop.hp * 100)),
      });
    }
  }
}

function spirit(
  battle: FieldBattle,
  view: Snapshot,
  wounds: ReadonlyMap<Squad, number>,
  shock: ReadonlyMap<Squad, number>,
  events: FieldEvent[],
): void {
  const { rules } = view.context;
  const m = rules.morale;
  const { map } = view.grid;
  const broke: Squad[] = [];
  for (const s of battle.squads) {
    if (!onField(s)) continue;
    const troop = view.troop(s);
    const before = s.morale;
    const wound = Math.min(s.hp, wounds.get(s) ?? 0);
    s.hp -= wound;
    if (s.hp <= 0) {
      s.hp = 0;
      s.status = "dead";
      s.fighting = null;
      s.shooting = null;
      events.push({ type: "dead", squad: s.id });
      broke.push(s);
      continue;
    }
    if (s.status === "fleeing") {
      const edge = 700;
      const out = s.x < edge || s.y < edge || s.x > map.size - edge || s.y > map.size - edge;
      if (out || battle.tick - s.fledAt > 45) {
        s.status = "gone";
        events.push({ type: "gone", squad: s.id });
      }
      continue;
    }
    const fright = div(div(wound * 10000, s.maxHp) * m.perLoss, 100) + (shock.get(s) ?? 0);
    s.morale -= pct(
      pct(pct(fright, 100 - (s.band?.drill.steady ?? 0)), 100 - view.gift(s, "steady")),
      100 - Math.min(100, effectPower(s, "steady")),
    );
    if (!s.fighting) heal(s, troop, div(s.maxHp * view.gift(s, "mending"), 1000));
    const led = battle.squads.some((h) => h.side === s.side && h.hero && inLine(h) && distance(h, s) <= m.heroReach);
    if (!s.fighting && wound === 0) s.morale += led ? m.heroRest : m.rest;
    else if (led) s.morale += div(m.heroRest, 5);
    s.morale = clamp(s.morale, 0, m.full * 100);
    if (troop.traits.includes("fearless")) s.morale = Math.max(s.morale, 100);
    if (s.deeds) s.deeds.lowest = Math.min(s.deeds.lowest, s.morale);
    if (before > m.shaken * 100 && s.morale <= m.shaken * 100 && s.morale > 0)
      events.push({ type: "shaken", squad: s.id });
  }
  // Panic spreads from those who ran or fell in this tick, all at once.
  const run = (s: Squad) => {
    s.status = "fleeing";
    s.fledAt = battle.tick;
    s.fighting = null;
    s.shooting = null;
    s.order = { kind: "none" };
    s.condition = null;
    s.way = [];
    s.wayTo = null;
    // Whoever was sent against it turns to those who still stand; a chase needs an order of its own.
    for (const o of battle.squads) {
      if (o.order.kind === "attack" && o.order.target === s.id) done(o);
    }
    events.push({ type: "fled", squad: s.id });
  };
  const fled = battle.squads.filter((s) => inLine(s) && s.morale <= 0);
  for (const s of fled) run(s);
  for (const gone of [...broke, ...fled]) {
    if (view.troop(gone).traits.includes("expendable")) continue;
    for (const s of battle.squads) {
      if (s.side !== gone.side || !inLine(s) || view.troop(s).traits.includes("fearless")) continue;
      if (distance(s, gone) <= m.friendReach) s.morale = Math.max(1, s.morale - m.friendFlees * 100);
    }
  }
}

/** Share of a side's strength that is still in line, in thousandths. */
export function strengthLeft(battle: Pick<FieldBattle, "squads">, side: FieldSide): number {
  let now = 0;
  let all = 0;
  for (const s of battle.squads) {
    if (s.side !== side) continue;
    all += div(s.maxHp, 100);
    if (inLine(s)) now += div(s.hp, 100);
  }
  return all === 0 ? 0 : div(now * 1000, all);
}

/** Tick length and time limit of a battle format. */
export function formatOf(rules: FieldRules, format: BattleFormatId): { tickSeconds: number; maxTicks: number } {
  const found = rules.formats[format];
  if (!found) throw new Error(`no rules for the battle format "${format}"`);
  return found;
}

function finish(battle: FieldBattle, rules: FieldRules, events: FieldEvent[]): void {
  const beaten = (side: FieldSide) => {
    const line = battle.squads.filter((s) => s.side === side && inLine(s)).length;
    return line * 100 <= battle.sides[side].squads * rules.defeatPercent;
  };
  const lost = { attacker: beaten("attacker"), defender: beaten("defender") };
  const late = battle.tick >= formatOf(rules, battle.format).maxTicks;
  if (!lost.attacker && !lost.defender && !late) return;
  if (lost.attacker !== lost.defender) battle.winner = lost.attacker ? "defender" : "attacker";
  else if (late && battle.siege) battle.winner = "defender";
  else {
    const gap = strengthLeft(battle, "attacker") - strengthLeft(battle, "defender");
    battle.winner = Math.abs(gap) < 30 ? "draw" : gap > 0 ? "attacker" : "defender";
  }
  battle.phase = "over";
  events.push({ type: "over", winner: battle.winner });
}

/** The walls' and towers' middle, for the camera and the commander. */
export const structureMiddle = middle;
