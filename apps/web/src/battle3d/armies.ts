import {
  cellAt,
  type FieldEvent,
  type FieldGrid,
  type FieldSide,
  type FieldView,
  fightersOf,
  ground,
  type Squad,
  zealOf,
} from "@atlas/battle/field";
import {
  type BakedModel,
  buildModel,
  type ClipName,
  Crowd,
  type Lod,
  lodFor,
  nationPalettes,
  type Palette,
  paletteOf,
  pixelsTall,
} from "@atlas/models";
import { type ModelRecipe, type NationId, type Skill, shootsAfar, type Troop } from "@atlas/shared";
import {
  type Camera,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Sphere,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector3,
} from "three";
import { type Footing, type Ranks, type Squeeze, squeeze } from "./footing";
import { mood } from "./light";
import type { Puffs } from "./puffs";
import type { Shots } from "./shots";

/** What a finished figure can be asked to draw. Shared between battles of one page. */
const baked = new Map<string, BakedModel>();

function modelOf(recipe: ModelRecipe): BakedModel {
  const key = JSON.stringify(recipe);
  let model = baked.get(key);
  if (!model) {
    model = buildModel(recipe);
    baked.set(key, model);
  }
  return model;
}

interface Soldier {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Place in the formation. */
  slot: number;
  clip: ClipName;
  time: number;
  old: ClipName;
  oldTime: number;
  blend: number;
  variant: number;
  dye: number;
  scale: number;
  /** Own rhythm, so that nobody moves in step, and a wobble of the place in the row. */
  pace: number;
  dx: number;
  dz: number;
  /** Radians: nobody looks exactly where the neighbour does. */
  glance: number;
  /** Seconds until the next blow, shot or fall. */
  next: number;
  doom: number;
  state: "alive" | "falling" | "dead";
  flash: number;
  hero: boolean;
}

/** One squad as people see it: a formation that follows the engine's point on the map. */
export interface Body {
  id: string;
  side: FieldSide;
  troop: Troop;
  squad: Squad;
  crowd: Crowd;
  heroCrowd: Crowd | null;
  /** Where the engine had it one tick ago and has it now, metres. */
  from: Place;
  to: Place;
  /** Where it is drawn. */
  x: number;
  z: number;
  /** Radians on the map: 0 = north, clockwise. */
  angle: number;
  /** Steps towards the enemy during a fight, so that the front rows meet. */
  pressX: number;
  pressZ: number;
  lift: number;
  columns: number;
  soldiers: Soldier[];
  count: number;
  speed: number;
  foe: Body | null;
  aim: Body | null;
  /** Shots per fighter already made in this tick. */
  seen: boolean;
  gone: boolean;
  /** Strikes with zeal now. */
  lit: boolean;
  /** How walls narrow the ranks, and for which ranks that was measured. */
  fit: { ranks: Ranks; squeeze: Squeeze } | null;
}

interface Place {
  x: number;
  z: number;
  angle: number;
}

/** Somebody who has come to a photograph. */
export interface Posing {
  body: Body;
  soldier: Soldier;
  /** Metres. */
  wide: number;
  tall: number;
  leads: boolean;
  flies: boolean;
}

const angleOf = (dir: number) => (dir * Math.PI) / 8;
const nearAngle = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return from + d;
};

/** Files per rank for a full squad: spears stand wide, riders deep, beasts in a loose crowd. */
const widths: Record<Troop["class"], number> = {
  infantry: 2.2,
  spears: 2.6,
  ranged: 2.1,
  cavalry: 1.5,
  flyer: 1.6,
  monster: 1,
  swarm: 1.5,
  support: 2.2,
  artillery: 3,
};

const maxFallen = 320;

/** What enemies of one's own nation wear: nobody takes their squad for their own. */
const rivals: Partial<Record<NationId, Partial<Palette>>> = {
  volnytsia: { cloth: "#262b29", cloth2: "#7a7462", trim: "#5f6a58", hide: "#3b3a34", metal2: "#8d8671" },
  kniazivstvo: { cloth: "#4b1c1b", cloth2: "#8a7a68", trim: "#80592f", hide: "#432b24", metal2: "#94683a" },
  zona: { cloth: "#29262a", cloth2: "#5f564c", trim: "#93392b", hide: "#3a2f2b", metal2: "#7d6a4e" },
};

/** Their own clothes for a nation; beasts are only darker. */
function foreign(own: Palette, nation: NationId): Palette {
  if (rivals[nation]) return { ...own, ...rivals[nation] };
  const next = { ...own };
  const ash = new Color("#2d2f2c");
  for (const [slot, much] of [
    ["cloth", 0.72],
    ["cloth2", 0.5],
    ["trim", 0.55],
    ["hide", 0.45],
  ] as const) {
    next[slot] = `#${new Color(own[slot]).lerp(ash, much).getHexString()}`;
  }
  return next;
}

export interface ArmiesOptions {
  grid: FieldGrid;
  troops: Record<string, Troop>;
  recipes: Record<string, ModelRecipe>;
  /** Painted textures by model, urls. */
  skins: Record<string, string>;
  /** The player's side: the other one changes colours when both field the same fighters. */
  side: FieldSide;
  puffs: Puffs;
  shots: Shots;
  /** What squads can do once in a while, by id. */
  skills: Record<string, Skill>;
  /** Phones draw plainer figures sooner. */
  plain: boolean;
}

export class Armies {
  readonly group = new Group();
  readonly bodies = new Map<string, Body>();
  /** Grows on a slow phone: figures become plain sooner. */
  thrift = 1;
  /** Somebody has fallen here, metres. */
  onFall: ((x: number, z: number) => void) | null = null;
  /** Where men can stand. Set once the town is built; until then they stand anywhere. */
  footing: Footing | null = null;
  private crowds = new Map<string, Crowd>();
  private fallen: Array<{ crowd: Crowd; soldier: Soldier; body: Body }> = [];
  private skins: Texture[] = [];
  /** Enemies who look like our own people wear the second palette. */
  private twins = new Set<string>();
  private shadows: InstancedMesh;
  private shadowTurn = new Quaternion();
  private matrix = new Matrix4();
  private place = new Vector3();
  private stretch = new Vector3();
  private frustum = new Frustum();
  private ball = new Sphere();
  private half: number;
  /** Seconds one tick lasts on the screen and how much of it has passed. */
  private span = 2;
  private passed = 0;
  /** Who has won: they shout for as long as anybody looks. */
  private joy: FieldSide | null = null;

  constructor(private readonly o: ArmiesOptions) {
    this.half = o.grid.map.size / 200;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const c = canvas.getContext("2d");
    if (c) {
      const g = c.createRadialGradient(32, 32, 2, 32, 32, 31);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.45, "rgba(255,255,255,0.75)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g;
      c.fillRect(0, 0, 64, 64);
    }
    const material = new MeshBasicMaterial({
      color: "#14160f",
      alphaMap: null,
      map: new CanvasTexture(canvas),
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.shadows = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material, 1600);
    this.shadows.instanceMatrix.setUsage(DynamicDrawUsage);
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1;
    this.shadowTurn.setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(-mood.sunFrom.x, -mood.sunFrom.z));
    this.group.add(this.shadows);
  }

  private crowdOf(model: string): Crowd {
    let crowd = this.crowds.get(model);
    if (!crowd) {
      const recipe = this.o.recipes[model];
      if (!recipe) throw new Error(`no model "${model}"`);
      crowd = new Crowd(modelOf(recipe));
      crowd.castShadow = false;
      const own = paletteOf(recipe);
      crowd.setPalettes([own, foreign(own, recipe.nation)]);
      const skin = this.o.skins[model];
      if (skin) this.wear(crowd, skin);
      this.crowds.set(model, crowd);
      this.group.add(crowd.group);
    }
    return crowd;
  }

  private wear(crowd: Crowd, url: string): void {
    new TextureLoader()
      .loadAsync(url)
      .then((texture) => {
        texture.colorSpace = SRGBColorSpace;
        texture.flipY = false;
        this.skins.push(texture);
        crowd.setSkin(texture);
      })
      .catch(() => {
        // The figure keeps the colours of its palette.
      });
  }

  /** Bakes the figures one by one, so that a phone can show how far it is. */
  async prepare(battle: FieldView, onStep: (done: number, all: number) => void): Promise<void> {
    const need = new Set<string>();
    const ours = new Set<string>();
    const nationOf = (model: string): NationId => this.o.recipes[model]?.nation ?? "wild";
    for (const s of battle.squads) {
      for (const model of [this.o.troops[s.troop]?.model ?? s.troop, ...(s.hero ? [s.hero.model] : [])]) {
        need.add(model);
        if (s.side === this.o.side) ours.add(model);
      }
    }
    const nations = new Set([...ours].map(nationOf));
    // Everybody has beasts, and a beast looks like itself.
    nations.delete("wild");
    for (const model of need) if (ours.has(model) || nations.has(nationOf(model))) this.twins.add(model);
    let done = 0;
    for (const id of need) {
      this.crowdOf(id);
      onStep(++done, need.size);
      await new Promise((r) => setTimeout(r));
    }
  }

  private placeOf(s: Squad): Place {
    return { x: s.x / 100 - this.half, z: s.y / 100 - this.half, angle: angleOf(s.dir) };
  }

  private enlist(s: Squad): Body {
    const troop = this.o.troops[s.troop] as Troop;
    const crowd = this.crowdOf(troop.model);
    const at = this.placeOf(s);
    const count = fightersOf(s, troop);
    const body: Body = {
      id: s.id,
      side: s.side,
      troop,
      squad: s,
      crowd,
      heroCrowd: s.hero ? this.crowdOf(s.hero.model) : null,
      from: at,
      to: at,
      x: at.x,
      z: at.z,
      angle: at.angle,
      pressX: 0,
      pressZ: 0,
      lift: 0,
      columns: this.columnsOf(troop, count, s),
      soldiers: [],
      count,
      speed: 0,
      foe: null,
      aim: null,
      seen: true,
      gone: false,
      lit: false,
      fit: null,
    };
    const loose = troop.class === "swarm" ? 0.34 : troop.class === "flyer" ? 0.25 : 0.15;
    const spacing = troop.spacing / 100;
    for (let i = 0; i < count + (s.hero ? 1 : 0); i++) {
      const hero = i === count;
      const slot = hero ? -1 : i;
      const soldier: Soldier = {
        x: 0,
        y: 0,
        z: 0,
        yaw: Math.PI - at.angle,
        slot,
        clip: "idle",
        time: Math.random() * 4,
        old: "idle",
        oldTime: 0,
        blend: 0,
        variant: i,
        dye: Math.random(),
        scale: hero ? 1.12 : 0.93 + Math.random() * 0.14,
        pace: 0.88 + Math.random() * 0.24,
        dx: (Math.random() - 0.5) * 2 * loose * spacing,
        dz: (Math.random() - 0.5) * 2 * loose * spacing,
        glance: (Math.random() - 0.5) * 0.44,
        next: Math.random() * 1.5,
        doom: -1,
        state: "alive",
        flash: 0,
        hero,
      };
      body.soldiers.push(soldier);
      const [x, z] = this.spot(body, soldier);
      soldier.x = x;
      soldier.z = z;
    }
    this.bodies.set(s.id, body);
    return body;
  }

  /** Ranks narrow down in a street and open up again on a square. */
  private columnsOf(troop: Troop, count: number, s: Squad): number {
    const room = this.o.grid.room[cellAt(this.o.grid, s)] ?? 4;
    const wide = Math.ceil(Math.sqrt(Math.max(1, count) * widths[troop.class]));
    if (room >= 4 || troop.traits.includes("flies")) return Math.max(1, wide);
    const metres = room * 4 + 2;
    return Math.max(2, Math.min(wide, Math.floor((metres * 100) / troop.spacing)));
  }

  /** How walls narrow the ranks right now; null in the air. */
  private fitOf(b: Body, ranks: Ranks): Squeeze | null {
    if (!this.footing || (b.troop.traits.includes("flies") && !b.foe)) return null;
    const old = b.fit?.ranks;
    // Asked for every man of every frame, measured only when the squad has moved.
    if (
      !b.fit ||
      !old ||
      Math.hypot(old.x - ranks.x, old.z - ranks.z) > 0.4 ||
      Math.abs(old.angle - ranks.angle) > 0.08 ||
      old.count !== ranks.count ||
      old.columns !== ranks.columns ||
      old.spacing !== ranks.spacing
    )
      b.fit = { ranks, squeeze: squeeze(this.footing, ranks) };
    return b.fit.squeeze;
  }

  /** Where a fighter belongs right now. */
  private spot(b: Body, s: Soldier): [number, number] {
    const spacing = (b.troop.spacing / 100) * (b.squad.status === "fleeing" ? 1.9 : 1);
    // Riders and flocks go as a wedge.
    const slant = b.troop.class === "cavalry" || b.troop.class === "flyer" ? 0.42 : 0;
    const { angle, count, columns } = b;
    const middle = { x: b.x + b.pressX, z: b.z + b.pressZ };
    const fit = this.fitOf(b, { ...middle, angle, count, columns, spacing, slant });
    const { x, z } = fit ?? middle;
    const rows = Math.ceil(count / columns);
    let across = 0;
    let along = (rows / 2) * spacing + 1.2;
    if (s.hero) along = Math.min(along, fit?.ahead ?? along);
    else {
      const row = Math.floor(s.slot / columns);
      const inRow = Math.min(columns, count - row * columns);
      const shift = b.troop.class === "swarm" && row % 2 ? 0.5 : 0;
      across = ((s.slot % columns) - (inRow - 1) / 2 + shift) * spacing;
      const narrow = fit?.sides[row * 2 + (across > 0 ? 1 : 0)] ?? 1;
      across = (across + s.dx) * narrow;
      along = ((rows - 1) / 2 - row) * spacing;
      along = along * (along > 0 ? (fit?.front ?? 1) : (fit?.back ?? 1)) + s.dz * narrow - Math.abs(across) * slant;
    }
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    return [x + cos * across + sin * along, z + sin * across - cos * along];
  }

  /** How high a squad with wings goes: over roofs, over heads, or down among those it fights with. */
  private heightOf(b: Body): number {
    if (!b.troop.traits.includes("flies")) return 0;
    const small = b.crowd.model.height < 1.5;
    if (b.foe) return small ? 1.7 : 0.7;
    const { grid } = this.o;
    const roofs = b.soldiers.some(
      (s) =>
        s.state === "alive" &&
        grid.ground[cellAt(grid, { x: (s.x + this.half) * 100, y: (s.z + this.half) * 100 })] === ground.building,
    );
    return roofs ? 15 : small ? 5.5 : 6.5;
  }

  /** Half the depth of the formation, metres. */
  private depth(b: Body): number {
    return ((Math.ceil(b.count / b.columns) - 1) / 2) * (b.troop.spacing / 100) + b.crowd.model.radius * 0.6;
  }

  /** How far from the middle the squad reaches: for picking it with a finger and for its ring. */
  sizeOf(b: Body): { wide: number; deep: number } {
    const spacing = b.troop.spacing / 100;
    return {
      wide: (Math.min(b.columns, b.count) * spacing) / 2 + 0.7,
      deep: (Math.ceil(b.count / b.columns) * spacing) / 2 + 0.7,
    };
  }

  /** Takes a new state of the battle. `seconds` is how long the way to it lasts; 0 jumps there. */
  sync(battle: FieldView, seconds: number, events: readonly FieldEvent[] = []): void {
    this.span = seconds;
    this.passed = 0;
    for (const s of battle.squads) {
      let b = this.bodies.get(s.id);
      if (!b) {
        if (s.status === "gone" || s.status === "dead") continue;
        b = this.enlist(s);
      }
      b.squad = s;
      b.from = { x: b.x, z: b.z, angle: b.angle };
      b.to = this.placeOf(s);
      b.to.angle = nearAngle(b.angle, b.to.angle);
      b.speed = seconds > 0 ? Math.hypot(b.to.x - b.from.x, b.to.z - b.from.z) / seconds : 0;
      if (seconds === 0) {
        b.x = b.to.x;
        b.z = b.to.z;
        b.angle = b.to.angle;
      }
      const left = s.status === "dead" || s.status === "gone" ? 0 : fightersOf(s, b.troop);
      if (s.status === "gone") b.gone = true;
      const lit = s.status === "line" && zealOf(battle, s).blows > 0;
      if (lit && !b.lit && seconds > 0) this.cheer(b);
      b.lit = lit;
      this.lose(b, b.count - left, seconds, battle);
      const columns = this.columnsOf(b.troop, Math.max(1, b.count), s);
      if (Math.abs(columns - b.columns) > (b.squad.fighting ? 3 : 0)) b.columns = columns;
      if (seconds === 0) {
        for (const x of b.soldiers) if (x.state === "alive") [x.x, x.z] = this.spot(b, x);
        b.lift = this.heightOf(b);
      }
    }
    for (const b of this.bodies.values()) {
      b.foe = (b.squad.fighting && this.bodies.get(b.squad.fighting)) || null;
      if (b.foe?.count === 0) b.foe = null;
      b.aim = (b.squad.shooting && this.bodies.get(b.squad.shooting)) || null;
    }
    for (const e of events) this.show(e, battle);
  }

  /** A word has reached them: those behind the front raise their weapons, and sparks go up from all. */
  private cheer(b: Body): void {
    const height = b.crowd.model.height;
    for (const s of b.soldiers) {
      if (s.state !== "alive") continue;
      if (s.hero || s.slot >= b.columns * 2 || !b.foe) this.play(s, "cheer", Math.random() * 0.25);
      this.o.puffs.burst("ember", 2, s.x, s.y + height * 0.7, s.z, 1.6);
    }
  }

  /** Picks who falls: those at the front in a fight, anyone under fire. */
  private lose(b: Body, n: number, seconds: number, battle: FieldView): void {
    if (n <= 0) {
      if (n < 0) this.heal(b, -n);
      return;
    }
    const alive = b.soldiers.filter((s) => s.state === "alive" && s.doom < 0 && !s.hero);
    if (b.gone) {
      for (const s of b.soldiers) s.state = "dead";
      b.count = 0;
      return;
    }
    const foe = b.squad.fighting ? battle.squads.find((s) => s.id === b.squad.fighting) : undefined;
    if (foe) {
      const [fx, fz] = [foe.x / 100 - this.half, foe.y / 100 - this.half];
      alive.sort(
        (p, q) => Math.hypot(p.x - fx, p.z - fz) - Math.hypot(q.x - fx, q.z - fz) + (Math.random() - 0.5) * 2.5,
      );
    } else alive.sort(() => Math.random() - 0.5);
    for (const s of alive.slice(0, n)) s.doom = Math.random() * Math.max(0.05, seconds * 0.9);
    if (b.count - n <= 0) for (const s of b.soldiers) if (s.hero && s.doom < 0) s.doom = seconds * 0.8;
    // The last ones in the ranks step forward into the gaps.
    b.count = Math.max(0, b.count - n);
    const staying = b.soldiers
      .filter((s) => s.state === "alive" && s.doom < 0 && !s.hero)
      .sort((p, q) => p.slot - q.slot);
    const free = new Set(Array.from({ length: b.count }, (_, i) => i));
    const homeless: Soldier[] = [];
    for (const s of staying) if (!free.delete(s.slot)) homeless.push(s);
    const gaps = [...free];
    for (const s of homeless) s.slot = gaps.shift() ?? s.slot;
  }

  private heal(b: Body, n: number): void {
    const back = b.soldiers.filter((s) => s.state !== "alive" && !s.hero).slice(-n);
    for (const s of back) {
      s.state = "alive";
      s.doom = -1;
      s.slot = b.count++;
      s.clip = "idle";
      [s.x, s.z] = this.spot(b, s);
    }
    this.fallen = this.fallen.filter((f) => f.soldier.state !== "alive");
  }

  private at(p: { x: number; y: number }): [number, number] {
    return [p.x / 100 - this.half, p.y / 100 - this.half];
  }

  private show(e: FieldEvent, battle: FieldView): void {
    const { puffs, shots } = this.o;
    if (e.type === "clash" && e.charge) {
      const b = this.bodies.get(e.b);
      if (b)
        for (let i = 0; i < 9; i++)
          puffs.burst("dust", 1, b.to.x + (Math.random() - 0.5) * 9, 0.4, b.to.z + (Math.random() - 0.5) * 9, 3, 1.3);
    } else if (e.type === "hit" && e.how === "cannon") {
      const [from, to] = [battle.structures.find((s) => s.id === e.from), this.bodies.get(e.to)];
      if (!from || !to) return;
      const [x, z] = this.at(from.a);
      const b = [to.to.x, 0.3, to.to.z] as const;
      puffs.burst("powder", 6, x, 3.4, z, 2.4, 1.6);
      shots.add("cannonball", [x, 3.4, z], b, 0, () => {
        puffs.burst("dust", 8, b[0], 0.3, b[2], 5, 1.6);
        puffs.burst("smoke", 3, b[0], 0.5, b[2], 2);
      });
    } else if (e.type === "hit" && e.how === "tower") {
      const [from, to] = [battle.structures.find((s) => s.id === e.from), this.bodies.get(e.to)];
      if (!from || !to) return;
      const [x, z] = this.at(from.a);
      for (let i = 0; i < 6; i++) {
        const v = to.soldiers[Math.floor(Math.random() * to.soldiers.length)];
        shots.add("arrow", [x, 7.4, z], v ? [v.x, 0.9, v.z] : [to.to.x, 0.9, to.to.z], Math.random() * this.span * 0.7);
      }
    } else if ((e.type === "hit" && e.how === "gun") || e.type === "shell") {
      const from = this.bodies.get(e.from);
      const wall = e.type === "shell" ? battle.structures.find((s) => s.id === e.structure) : undefined;
      const to = e.type === "hit" ? this.bodies.get(e.to)?.to : undefined;
      if (!from || !(wall || to)) return;
      const [x, z] = wall
        ? this.at({ x: (wall.a.x + (wall.b?.x ?? wall.a.x)) / 2, y: (wall.a.y + (wall.b?.y ?? wall.a.y)) / 2 })
        : [to?.x ?? 0, to?.z ?? 0];
      for (const s of from.soldiers.filter((g) => g.state === "alive" && !g.hero)) {
        const wait = Math.random() * this.span * 0.5;
        const [px, pz] = [s.x + Math.sin(s.yaw), s.z + Math.cos(s.yaw)];
        const spot = [x + (Math.random() - 0.5) * 3, 0.4, z + (Math.random() - 0.5) * 3] as const;
        // Engines throw bolts, guns throw balls and smoke.
        if (from.troop.shot?.walls === 0) {
          for (let i = 0; i < 4; i++) shots.add("arrow", [px, 1.6, pz], spot, wait + i * 0.05);
          continue;
        }
        puffs.burst("powder", 5, px, 1.5, pz, 2, 1.5);
        shots.add("cannonball", [px, 1.5, pz], spot, wait, () => {
          puffs.burst("dust", 7, spot[0], 0.3, spot[2], 4, 1.5);
          if (from.troop.shot?.radius) puffs.burst("fire", 6, spot[0], 0.5, spot[2], 4, 1.2);
        });
      }
    } else if (e.type === "skill") {
      const b = this.bodies.get(e.squad);
      if (!b) return;
      this.cheer(b);
      const skill = this.o.skills[e.skill];
      const at = (e.foe && this.bodies.get(e.foe)?.to) || b.to;
      if (skill?.mend) puffs.burst("heal", 14, b.to.x, 1, b.to.z, 5, 1.4);
      if (skill?.blow) puffs.burst("dust", 14, at.x, 0.5, at.z, 5, 1.7);
      else if (skill?.foes) puffs.burst("magic", 14, at.x, 1, at.z, 5, 1.4);
    } else if (e.type === "breach") {
      const s = battle.structures.find((x) => x.id === e.structure);
      if (!s) return;
      const [x, z] = this.at({ x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 });
      puffs.burst("splinter", 26, x, 1.4, z, 6);
      puffs.burst("dust", 12, x, 0.6, z, 4, 1.8);
    } else if (e.type === "cast") {
      const b = e.squad ? this.bodies.get(e.squad) : undefined;
      const [x, z] = e.at ? this.at(e.at) : b ? [b.to.x, b.to.z] : [0, 0];
      const kind =
        e.spell === "fire-rain" ? "fire" : e.spell === "regrowth" || e.spell === "rally-call" ? "heal" : "magic";
      if (e.spell !== "fog") puffs.burst(kind, 22, x, 1, z, 7, 1.5);
    } else if (e.type === "over" && e.winner !== "draw") {
      this.joy = e.winner;
      for (const b of this.bodies.values()) if (b.side === e.winner && b.squad.status === "line") this.cheer(b);
    }
  }

  private play(s: Soldier, clip: ClipName, time = 0): void {
    if (s.clip === clip) return;
    s.old = s.clip;
    s.oldTime = s.time;
    s.blend = 1;
    s.clip = clip;
    s.time = time;
  }

  /** Moves everybody by `dt` seconds of the battle's time. */
  update(dt: number, clock: number): void {
    this.passed += dt;
    const t = this.span > 0 ? Math.min(1, this.passed / this.span) : 1;
    for (const b of this.bodies.values()) {
      b.x = b.from.x + (b.to.x - b.from.x) * t;
      b.z = b.from.z + (b.to.z - b.from.z) * t;
      const turn = Math.min(1, t * 2.2);
      b.angle = b.from.angle + (b.to.angle - b.from.angle) * turn * turn * (3 - 2 * turn);
    }
    for (const b of this.bodies.values()) {
      if (b.soldiers.length === 0) continue;
      this.press(b, dt);
      this.march(b, dt, clock);
    }
    for (const f of this.fallen) f.soldier.time += dt;
    while (this.fallen.length > maxFallen) this.fallen.shift();
  }

  /** Brings the front rows of two fighting squads together. */
  private press(b: Body, dt: number): void {
    let [px, pz] = [0, 0];
    if (b.foe) {
      const [dx, dz] = [b.foe.x - b.x, b.foe.z - b.z];
      const far = Math.hypot(dx, dz) || 1;
      const gap = Math.max(-1.5, far - this.depth(b) - this.depth(b.foe) - 0.9) / 2;
      px = (dx / far) * gap;
      pz = (dz / far) * gap;
    }
    const ease = 1 - Math.exp(-dt * 2.4);
    b.pressX += (px - b.pressX) * ease;
    b.pressZ += (pz - b.pressZ) * ease;
    if (b.troop.traits.includes("flies")) b.lift += (this.heightOf(b) - b.lift) * (1 - Math.exp(-dt * 1.1));
  }

  private march(b: Body, dt: number, clock: number): void {
    const { clips, height, radius } = b.crowd.model;
    const flies = b.troop.traits.includes("flies");
    const fast = b.speed * 1.5 + 2.2;
    const fleeing = b.squad.status === "fleeing";
    const [vx, vz] =
      this.passed < this.span ? [(b.to.x - b.from.x) / this.span, (b.to.z - b.from.z) / this.span] : [0, 0];
    const rank = b.columns * (b.troop.class === "swarm" || b.troop.class === "monster" ? 4 : 2);
    if (b.lit && Math.random() < dt * 22) {
      const s = b.soldiers[Math.floor(Math.random() * b.soldiers.length)];
      if (s?.state === "alive")
        this.o.puffs.add("ember", s.x, s.y + height * (0.5 + Math.random() * 0.6), s.z, [0, 0.8, 0], 1);
    }
    // Guns are loaded for a while: they shoot when the battle says so, not each at its own time.
    const ranged = shootsAfar(b.troop) && !b.troop.shot;
    const front = b.foe
      ? b.foe.soldiers.filter(
          (s) => s.state === "alive" && s.slot >= 0 && s.slot < Math.max(4, (b.foe as Body).columns),
        )
      : [];
    for (const s of b.soldiers) {
      if (s.state === "dead") continue;
      s.blend = Math.max(0, s.blend - dt * 5);
      s.flash = Math.max(0, s.flash - dt * 5);
      if (s.state === "falling") continue;
      if (s.doom >= 0) {
        s.doom -= dt;
        if (s.doom < 0) {
          this.fall(b, s);
          continue;
        }
      }
      let [tx, tz] = this.spot(b, s);
      let look = Math.PI - b.angle + s.glance;
      let striking = false;
      if (b.foe && front.length > 0 && (s.hero || s.slot < rank)) {
        const column = s.hero ? front.length / 2 : ((s.slot % b.columns) + 0.5) / Math.min(b.columns, b.count);
        const target = front[
          Math.min(front.length - 1, Math.floor((1 - Math.min(0.999, column)) * front.length))
        ] as Soldier;
        const [ex, ez] = [target.x - tx, target.z - tz];
        const far = Math.hypot(ex, ez) || 1;
        const reach = radius + b.foe.crowd.model.radius + 0.55 + (s.hero ? 0 : Math.floor(s.slot / b.columns) * 0.9);
        // Meet half way: both of them walk to the line between their places.
        const go = Math.max(0, (far - reach) * 0.62);
        tx += (ex / far) * go;
        tz += (ez / far) * go;
        look = Math.atan2(target.x - s.x, target.z - s.z);
        striking = Math.hypot(target.x - s.x, target.z - s.z) < reach + 1.6;
      } else if (b.aim) look = Math.atan2(b.aim.x - s.x, b.aim.z - s.z);
      if (fleeing) {
        const [dx, dz] = [b.to.x - b.from.x, b.to.z - b.from.z];
        if (dx || dz) look = Math.atan2(dx, dz);
      }
      const [mx, mz] = [tx - s.x, tz - s.z];
      const off = Math.hypot(mx, mz);
      let [wx, wz] = [vx + mx * 2.2 * s.pace, vz + mz * 2.2 * s.pace];
      const want = Math.hypot(wx, wz);
      const top = fast * s.pace;
      if (want > top) {
        wx *= top / want;
        wz *= top / want;
      }
      if (off < 0.12 && b.speed < 0.1) wx = wz = 0;
      s.x += wx * dt;
      s.z += wz * dt;
      const speed = Math.hypot(wx, wz);
      if (speed > 0.7 && !striking) look = Math.atan2(wx, wz);
      s.yaw = nearAngle(look, s.yaw);
      s.yaw += (look - s.yaw) * (1 - Math.exp(-dt * (height > 3 ? 4 : 9)));
      s.y = flies ? b.lift + Math.sin(clock * 1.7 + s.dye * 20) * 0.35 + s.dye * (height < 1.5 ? 3.2 : 1.1) : 0;

      const acting = s.clip === "attack" || s.clip === "attack2" || s.clip === "shoot" || s.clip === "cheer";
      s.time += dt * (acting ? s.pace : 1);
      const busy = acting && s.time < clips[s.clip].seconds;
      s.next -= dt;
      if (speed > 0.45 && !(striking && busy)) {
        const gait: ClipName = speed > Math.max(1.9, clips.walk.distance / clips.walk.seconds) * 1.25 ? "run" : "walk";
        if (s.clip !== gait) this.play(s, gait, s.dye * clips[gait].seconds);
        // Feet keep up with the ground.
        const own = clips[gait].distance / clips[gait].seconds;
        if (own > 0.1) s.time += dt * (Math.min(1.9, speed / own) - 1);
        if ((height > 2 || b.troop.class === "cavalry") && !flies && Math.random() < dt * speed * 0.12)
          this.o.puffs.add("dust", s.x, 0.25, s.z, [0, 0.3, 0], 1);
      } else if (striking) {
        if (!busy && s.next <= 0) {
          this.play(s, Math.random() < 0.6 ? "attack" : "attack2");
          s.next = clips[s.clip].seconds / s.pace + Math.random() * 0.9;
          if (Math.random() < 0.18)
            this.o.puffs.burst("spark", 2, s.x + Math.sin(s.yaw) * 0.9, height * 0.6, s.z + Math.cos(s.yaw) * 0.9, 2.5);
        } else if (!busy) this.play(s, "idle", s.dye * 3);
      } else if (b.aim && ranged) {
        if (!busy && s.next <= 0) {
          this.play(s, "shoot");
          s.time = 0;
          s.next = Math.max(this.span, clips.shoot.seconds) * (0.85 + Math.random() * 0.4);
          this.shoot(b, s, b.aim, clips.shoot.seconds * 0.55);
        } else if (!busy) this.play(s, "idle", s.dye * 3);
      } else if (!busy) {
        const loud = this.joy === b.side ? 0.9 : b.foe ? 0.12 : 0;
        if (!fleeing && Math.random() < dt * loud) this.play(s, "cheer");
        else this.play(s, "idle", s.dye * 3);
      }
    }
  }

  private shoot(b: Body, s: Soldier, target: Body, wait: number): void {
    const alive = target.soldiers.filter((x) => x.state === "alive");
    const victim = alive[Math.floor(Math.random() * alive.length)];
    if (!victim) return;
    const weapon = b.crowd.model.recipe.human?.parts.main;
    const gun = weapon === "musket" || weapon === "rifle";
    const high = b.crowd.model.height;
    const [sin, cos] = [Math.sin(s.yaw), Math.cos(s.yaw)];
    const a = [s.x + sin * 0.9, s.y + high * 0.76, s.z + cos * 0.9] as const;
    const miss = () => (Math.random() - 0.5) * 1.4;
    const z = [victim.x + miss(), victim.y + target.crowd.model.height * 0.5, victim.z + miss()] as const;
    const { puffs, shots } = this.o;
    const hit = () => {
      victim.flash = 0.6;
    };
    if (b.troop.attack === "magic-area") {
      const big = high > 3;
      shots.add("orb", a, z, wait, () => {
        hit();
        puffs.burst(big ? "fire" : "magic", big ? 16 : 5, z[0], z[1], z[2], big ? 6 : 2.6, big ? 2 : 1);
      });
    } else if (gun) {
      shots.add("ball", a, z, wait, () => {
        hit();
        puffs.burst("powder", 2, a[0] + sin * 0.7, a[1], a[2] + cos * 0.7, 1.2);
      });
    } else shots.add("arrow", a, z, wait, hit);
  }

  private fall(b: Body, s: Soldier): void {
    s.state = "falling";
    s.doom = -1;
    this.play(s, Math.random() < 0.5 ? "die" : "die2");
    s.time = 0;
    if (b.crowd.model.height < 3.2) this.o.puffs.burst("blood", 2, s.x, b.crowd.model.height * 0.6, s.z, 1.6);
    else this.o.puffs.burst("dust", 10, s.x, 0.4, s.z, 4, 2);
    this.fallen.push({ crowd: s.hero && b.heroCrowd ? b.heroCrowd : b.crowd, soldier: s, body: b });
    this.onFall?.(s.x, s.z);
  }

  /** Those who come to a photograph: some of every squad that still stands, whoever leads it first. */
  guests(side: FieldSide, sharesOf: (counts: readonly number[]) => readonly number[]): Posing[] {
    const squads = [...this.bodies.values()].filter((b) => b.side === side && b.count > 0 && !b.gone);
    const men = squads.map((b) => b.soldiers.filter((s) => s.state === "alive"));
    const shares = sharesOf(men.map((m) => m.length));
    return squads.flatMap((body, i) =>
      [...(men[i] as Soldier[])]
        .sort((a, b) => Number(b.hero) - Number(a.hero))
        .slice(0, shares[i])
        .map((soldier) => {
          const { model } = soldier.hero && body.heroCrowd ? body.heroCrowd : body.crowd;
          return {
            ...{ body, soldier, leads: soldier.hero },
            ...{ wide: model.radius, tall: model.height, flies: model.flying },
          };
        }),
    );
  }

  /** Draws nobody but these, each where they are told to stand. The next `draw` brings the battle back. */
  pose(guests: ReadonlyArray<Posing & Pick<Soldier, "x" | "y" | "z" | "yaw" | "clip" | "time">>): void {
    for (const c of this.crowds.values()) c.begin();
    guests.forEach(({ body, soldier, x, y, z, yaw, clip, time, wide, tall }, i) => {
      const crowd = soldier.hero && body.heroCrowd ? body.heroCrowd : body.crowd;
      crowd.add(soldier.variant, 0, this.item({ ...soldier, x, y, z, yaw, clip, time, blend: 1, flash: 0 }, body));
      this.shadow(i, x, y, z, wide, tall);
    });
    for (const c of this.crowds.values()) c.end();
    this.shadows.count = guests.length;
    this.shadows.instanceMatrix.needsUpdate = true;
  }

  /** The soft shadow at somebody's feet. */
  private shadow(i: number, x: number, y: number, z: number, wide: number, high: number): void {
    const long = Math.min(high * 0.78, 5) + wide;
    const k = y > 1 ? 0.75 : 0.5;
    this.place.set(x - mood.sunFrom.x * (long * k + y * 0.8), 0.045, z - mood.sunFrom.z * (long * k + y * 0.8));
    this.stretch.set(wide * 1.5, 1, long * 1.35);
    this.shadows.setMatrixAt(i, this.matrix.compose(this.place, this.shadowTurn, this.stretch));
  }

  /** Puts everybody who is in sight into the graphics card's lists. Returns how many are drawn. */
  draw(camera: Camera, screenHeight: number): number {
    this.frustum.setFromProjectionMatrix(
      this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    for (const c of this.crowds.values()) c.begin();
    const eye = camera.position;
    let drawn = 0;
    const [close, distant] = this.o.plain ? [330, 74] : [190, 40];
    const [near, far] = [close * this.thrift, distant * this.thrift];
    let shade = 0;
    for (const b of this.bodies.values()) {
      if (b.count === 0 && !b.soldiers.some((s) => s.state === "alive")) continue;
      const { wide, deep } = this.sizeOf(b);
      this.ball.center.set(b.x + b.pressX, b.lift, b.z + b.pressZ);
      this.ball.radius = Math.hypot(wide, deep) + b.crowd.model.height + 4;
      if (!this.frustum.intersectsSphere(this.ball)) continue;
      const away = eye.distanceTo(this.ball.center);
      const { height, radius } = b.crowd.model;
      const pixels = pixelsTall(Math.max(height, 1.6), Math.max(away - deep, 1), camera, screenHeight);
      const lod: Lod = lodFor(pixels, near, far);
      for (const s of b.soldiers) {
        if (s.state !== "alive") continue;
        const crowd = s.hero && b.heroCrowd ? b.heroCrowd : b.crowd;
        crowd.add(s.variant, s.hero && lod === 2 ? 1 : lod, this.item(s, b));
        if (shade < 1600) this.shadow(shade++, s.x, s.y, s.z, s.hero ? crowd.model.radius : radius, height);
        drawn++;
      }
    }
    for (const { crowd, soldier, body } of this.fallen) {
      this.ball.center.set(soldier.x, 0, soldier.z);
      this.ball.radius = crowd.model.height;
      if (!this.frustum.intersectsSphere(this.ball)) continue;
      const away = eye.distanceTo(this.ball.center);
      const pixels = pixelsTall(Math.max(crowd.model.height, 1.6), away, camera, screenHeight);
      crowd.add(soldier.variant, lodFor(pixels, near * 1.4, far * 1.5), this.item(soldier, body));
      drawn++;
    }
    for (const c of this.crowds.values()) c.end();
    this.shadows.count = shade;
    this.shadows.instanceMatrix.needsUpdate = true;
    return drawn;
  }

  /** Whether a squad of the enemy looks like our own people and wears the second palette. */
  private rival(b: Body): boolean {
    return b.side !== this.o.side && this.twins.has(b.crowd.model.recipe.id);
  }

  /** The colours of a squad's flag. */
  flagOf(b: Body): { cloth: string; edge: string } {
    const { nation } = b.crowd.model.recipe;
    const own = nationPalettes[nation];
    const { cloth, metal2 } = this.rival(b) ? foreign(own, nation) : own;
    return { cloth: nation === "wild" ? "#6b4a2a" : cloth, edge: metal2 };
  }

  private item(s: Soldier, b: Body) {
    return {
      palette: this.rival(b) ? 1 : 0,
      x: s.x,
      y: s.state === "alive" ? s.y : Math.max(0, s.y - s.time * s.time * 6),
      z: s.z,
      yaw: s.yaw,
      scale: s.scale,
      clip: s.clip,
      time: s.time,
      dye: s.dye,
      flash: s.flash,
      ...(s.blend > 0 ? { from: { clip: s.old, time: s.oldTime, weight: s.blend } } : {}),
    };
  }

  dispose(): void {
    // Geometry comes back to the graphics card by itself if the same figures are needed again.
    for (const c of this.crowds.values()) c.dispose();
    for (const t of this.skins) t.dispose();
    this.shadows.geometry.dispose();
    const material = this.shadows.material as MeshBasicMaterial;
    material.map?.dispose();
    material.dispose();
    this.shadows.dispose();
    this.group.removeFromParent();
  }
}
