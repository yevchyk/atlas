import {
  cellAt,
  cellSize,
  type FieldEvent,
  type FieldGrid,
  type FieldSide,
  type FieldStage,
  type FieldView,
  ground,
  solid,
} from "@atlas/battle/field";
import { createRng, type FieldMap, type ModelRecipe, type Skill, type Troop } from "@atlas/shared";
import { ACESFilmicToneMapping, Color, PCFShadowMap, Scene, Vector3, WebGLRenderer } from "three";
import { Armies, type Body } from "./armies";
import { FieldCamera, type TapInfo } from "./camera";
import type { Cutaway } from "./cutaway";
import { Footing } from "./footing";
import { Fort } from "./fort";
import { edgeOf } from "./frame";
import { createGround, type Ground } from "./ground";
import { flagFor, type Grounds, groupEye, placeOf, rowsOf, settingFor, sharesOf } from "./group";
import { createKeep, type Keep } from "./keep";
import { daySky, type FieldSky, mood } from "./light";
import { Frame, Standards, type Way, Ways } from "./marks";
import { NightFires, nightSky, nightWindows } from "./night";
import { BattleNoise } from "./noise";
import { Puffs } from "./puffs";
import { createScatter, type Scatter } from "./scatter";
import { Shots } from "./shots";
import { seeThrough } from "./sight";
import { createTown, type Town } from "./town";
import { Traces } from "./traces";
import { createTrees, type Trees, treePlaces } from "./trees";
import { Weather } from "./weather";

export interface ViewOptions {
  canvas: HTMLCanvasElement;
  map: FieldMap;
  grid: FieldGrid;
  troops: Record<string, Troop>;
  recipes: Record<string, ModelRecipe>;
  /** Painted textures by model, urls. */
  skins: Record<string, string>;
  /** What squads can do once in a while, by id. */
  skills: Record<string, Skill>;
  /** Whose side the player leads: friends are drawn in calm colours, enemies in warm ones. */
  side: FieldSide;
  /** Draw plainer: phones and weak graphics. */
  plain: boolean;
  /** Under the moon, by the light of fires. */
  night?: boolean;
  /** Whose keep stands on the field. */
  castle?: FieldStage["castle"];
}

export const sideColors = { own: "#7fb6ff", foe: "#ff6f5a", chosen: "#ffd98a" } as const;

const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A label over a squad: where it is on the screen this frame. */
export interface TagPlace {
  id: string;
  x: number;
  y: number;
  /** Metres from the camera. */
  away: number;
  shown: boolean;
}

/** The way to the closest enemy while none is on the screen. */
export interface FarPlace {
  id: string;
  x: number;
  y: number;
  /** Radians, 0 is to the right, a quarter of the circle is down. */
  angle: number;
  metres: number;
}

/** Square centimetres inside a flat list of corners. */
function areaOf(flat: readonly number[]): number {
  let twice = 0;
  for (let i = 0; i < flat.length; i += 2) {
    const j = (i + 2) % flat.length;
    twice += (flat[i] as number) * (flat[j + 1] as number) - (flat[j] as number) * (flat[i + 1] as number);
  }
  return Math.abs(twice) / 2;
}

/** The battlefield on the screen: the city, the armies and everything that flies. Knows nothing about rules. */
export class FieldScene {
  readonly camera: FieldCamera;
  readonly armies: Armies;
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private sky: FieldSky;
  private fires: NightFires | null = null;
  private ground: Ground | null = null;
  private town: Town | null = null;
  private keep: Keep | null = null;
  private trees: Trees | null = null;
  private woods: ReadonlyArray<{ x: number; z: number; scale: number }> = [];
  private scatter: Scatter | null = null;
  private fort = new Fort();
  private puffs: Puffs;
  private shots: Shots;
  private traces: Traces | null = null;
  private weather: Weather;
  private trodden: { x: number; z: number }[] = [];
  private standards = new Standards();
  private frames: Frame[] = [];
  private ways = new Ways();
  private battle: FieldView | null = null;
  private noise: BattleNoise;
  private clock = 0;
  private half: number;
  private width = 1;
  private height = 1;
  private sharpness = 1;
  private slow = 0;
  /** Seconds until the next search for houses in the way. */
  private peek = 0;
  private point = new Vector3();
  /** Squads with a bright frame, squads aimed at, and lines to draw. The screen sets them. */
  chosen = new Set<string>();
  aimed: string | null = null;
  lines: Way[] = [];
  /** The one squad the player leads and whom it goes for: the sign beyond the edge speaks about these two. */
  leads: { squad: string; foe: string | null } | null = null;
  zone: { x: number; y: number; w: number; h: number } | null = null;
  private zoneFrame = new Frame();
  onTags: ((tags: TagPlace[], far: FarPlace | null) => void) | null = null;

  constructor(private readonly o: ViewOptions) {
    this.half = o.map.size / 200;
    const renderer = new WebGLRenderer({ canvas: o.canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer = renderer;
    const gl = renderer.getContext();
    seeThrough.samples.value = gl.getParameter(gl.SAMPLES) as number;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    const reach = { reach: this.half * 1.08, shadowPixels: o.plain ? 2048 : 4096 };
    this.sky = (o.night ? nightSky : daySky)(renderer, this.scene, reach);
    // How much of the field is under roofs: a dense city is looked at from higher up.
    const roofs = o.map.buildings.reduce((sum, b) => sum + areaOf(b.outline), 0) / o.map.size ** 2;
    this.camera = new FieldCamera(o.canvas, this.half, undefined, Math.min(0.52, roofs * 2));
    this.puffs = new Puffs(o.plain ? 260 : 520);
    if (o.night) this.fires = new NightFires(o.map, this.puffs, this.scene);
    this.shots = new Shots(o.plain ? 260 : 420, this.puffs);
    this.weather = new Weather(this.half, o.grid, this.puffs, () => this.traces);
    this.armies = new Armies({ ...o, puffs: this.puffs, shots: this.shots });
    this.noise = new BattleNoise(this.armies, this.camera, o.side, this.half);
    this.scene.add(
      this.armies.group,
      this.puffs.mesh,
      this.shots.mesh,
      this.standards.group,
      this.ways.mesh,
      this.fort.group,
      this.zoneFrame.mesh,
    );
  }

  /** Builds the city and the figures. `onStep` gets 0..1. */
  async prepare(battle: FieldView, onStep: (share: number, what: "city" | "army") => void): Promise<void> {
    const { map, grid, plain } = this.o;
    const breath = () => new Promise((r) => setTimeout(r));
    onStep(0.02, "city");
    await breath();
    const castle = battle.siege
      ? map.buildings
          .filter((b) => b.kind === "castle")
          .map((b) => {
            const [x, y] = [0, 1].map((k) => ((b.outline[k] as number) + (b.outline[k + 4] as number)) / 2) as [
              number,
              number,
            ];
            return [x, y, 3300] as const;
          })
      : [];
    this.ground = await createGround(map, { detail: plain ? 1536 : 2560, castle });
    this.scene.add(this.ground.mesh);
    onStep(0.2, "city");
    await breath();
    this.town = await createTown(map, { plain, ...(this.o.night ? { windows: nightWindows } : {}) });
    this.scene.add(this.town.group);
    if (this.o.castle) {
      const [enemy, light] = [map.zones.attacker, this.fires?.light ?? null];
      this.keep = await createKeep(this.o.castle, { size: map.size, enemy, plain, light });
      this.scene.add(this.keep.group);
      if (this.fires) this.fires.lanterns = this.keep.lamps;
    }
    const houses = [this.town, this.keep].flatMap((x) => x?.cutaway.units ?? []);
    const wet = (x: number, z: number) =>
      grid.ground[cellAt(grid, { x: (x + this.half) * 100, y: (z + this.half) * 100 })] === ground.water;
    this.armies.footing = new Footing(
      this.half * 2,
      houses.flatMap((u) => u.rings),
      wet,
    );
    onStep(0.34, "city");
    await breath();
    const walls = battle.structures;
    const free = (x: number, y: number, reach: number) => {
      const cell = cellAt(grid, { x, y });
      const kind = grid.ground[cell];
      if (solid(grid, cell) || kind === ground.street || kind === ground.bridge || (grid.room[cell] as number) < reach)
        return false;
      return (
        castle.every(([cx, cy, r]) => Math.hypot(x - cx, y - cy) > r + 900) &&
        walls.every((w) => Math.hypot(x - w.a.x, y - w.a.y) > 700)
      );
    };
    const woods = treePlaces(map, free, plain ? 0.62 : 1);
    this.woods = woods;
    this.trees = await createTrees(woods);
    this.scene.add(this.trees.group);
    this.scatter = createScatter(map, grid, plain ? 5200 : 11000);
    this.traces = new Traces(map, grid, plain);
    this.scene.add(this.scatter.group, this.traces.mesh);
    this.armies.onFall = (x, z) => {
      if (Math.random() < 0.16) this.traces?.leave("litter", x, z, 1.7 + Math.random() * 0.7);
    };
    await this.fort.build(battle, map.size);
    onStep(0.45, "army");
    await breath();
    await this.armies.prepare(battle, (done, all) => onStep(0.45 + (0.5 * done) / all, "army"));
    await this.noise.prepare();
    this.sky.sun.shadow.needsUpdate = true;
    this.fires?.sync(battle.structures);
    this.fires?.dress(this.scene);
    onStep(0.97, "army");
    await this.renderer.compileAsync(this.scene, this.camera.camera);
    onStep(1, "army");
  }

  resize(width: number, height: number, density: number): void {
    this.width = width;
    this.height = height;
    this.sharpness = Math.min(density, 2);
    this.renderer.setPixelRatio(this.sharpness);
    this.renderer.setSize(width, height, false);
    this.camera.resize(width, height);
    if (this.clock > 0) this.renderer.render(this.scene, this.camera.camera);
  }

  /** The new state after a tick; `seconds` is how long the way to it takes on the screen. */
  sync(battle: FieldView, seconds: number, events: readonly FieldEvent[] = []): void {
    this.battle = battle;
    this.armies.sync(battle, seconds, events);
    this.noise.sync(battle, seconds, events);
    if (this.fort.sync(battle)) {
      this.sky.sun.shadow.needsUpdate = true;
      this.fires?.sync(battle.structures);
    }
    this.tread(battle);
  }

  /** Where squads fight for a while the grass is trodden down. */
  private tread(battle: FieldView): void {
    for (const s of battle.squads) {
      const foe = s.fighting && s.side === this.o.side ? battle.squads.find((f) => f.id === s.fighting) : null;
      if (!foe) continue;
      const [x, z] = [(s.x + foe.x) / 200 - this.half, (s.y + foe.y) / 200 - this.half];
      if (this.trodden.some((p) => Math.hypot(p.x - x, p.z - z) < 7)) continue;
      this.trodden.push({ x, z });
      this.traces?.leave(this.trodden.length % 2 ? "trample" : "mud", x, z, 7 + Math.random() * 3, 0.34);
    }
  }

  /** Whether a squad stands where the player sees it: on the screen and not under the panels. */
  inSight(id: string): boolean {
    const b = this.armies.bodies.get(id);
    if (!b) return false;
    const { x, y, z } = this.point.set(b.x, b.lift + 1, b.z).project(this.camera.camera);
    return (
      z < 1 &&
      Math.abs(x) < 0.85 &&
      y < 0.86 - (2 * this.camera.roof) / this.height &&
      y > (2 * this.camera.covered) / this.height - 0.95
    );
  }

  /**
   * The squad under a finger: the closest one within a fingertip. `prefer` wins against a neighbour of the other
   * side that is as close: with a squad in the hand one points at an enemy.
   */
  squadAt(tap: Pick<TapInfo, "x" | "y" | "ground">, side?: FieldSide, prefer?: FieldSide): string | null {
    let best: string | null = null;
    let least = Number.POSITIVE_INFINITY;
    const box = this.o.canvas.getBoundingClientRect();
    for (const b of this.armies.bodies.values()) {
      if (b.count === 0 || b.gone || (side && b.side !== side)) continue;
      const { wide, deep } = this.armies.sizeOf(b);
      const reach = Math.max(wide, deep) + 0.8;
      const near = tap.ground
        ? Math.hypot(tap.ground.x - b.x - b.pressX, tap.ground.z - b.z - b.pressZ)
        : Number.POSITIVE_INFINITY;
      this.point.set(b.x + b.pressX, b.lift + b.crowd.model.height * 0.5, b.z + b.pressZ).project(this.camera.camera);
      const pixels = Math.hypot(
        ((this.point.x + 1) / 2) * box.width + box.left - tap.x,
        ((1 - this.point.y) / 2) * box.height + box.top - tap.y,
      );
      // The label hangs above the men and belongs to them.
      this.point.set(b.x + b.pressX, b.lift + b.crowd.model.height * 1.6, b.z + b.pressZ).project(this.camera.camera);
      const label = Math.hypot(
        (((this.point.x + 1) / 2) * box.width + box.left - tap.x) / 1.4,
        ((1 - this.point.y) / 2) * box.height + box.top - 22 - tap.y,
      );
      const score = Math.min(near / reach, pixels / 34, label / 30);
      const wish = prefer && b.side !== prefer ? score * 2 : score;
      if (score < 1 && wish < least) {
        least = wish;
        best = b.id;
      }
    }
    return best;
  }

  private colorOf(b: Body): string {
    return b.side === this.o.side ? sideColors.own : sideColors.foe;
  }

  private marks(): void {
    let n = 0;
    const far = this.camera.distance;
    const thick = Math.max(0.13, far * 0.0032);
    const next = () => {
      let f = this.frames[n];
      if (!f) {
        f = new Frame();
        this.frames.push(f);
        this.scene.add(f.mesh);
      }
      n++;
      return f;
    };
    for (const b of this.armies.bodies.values()) {
      if (b.count === 0 || b.gone) continue;
      const { wide, deep } = this.armies.sizeOf(b);
      const chosen = this.chosen.has(b.id);
      const aimed = this.aimed === b.id;
      const color = chosen ? sideColors.chosen : this.colorOf(b);
      const pulse = aimed ? 0.75 + Math.sin(this.clock * 7) * 0.25 : 1;
      if (b.squad.status === "fleeing" && !chosen) continue;
      const loud = chosen || aimed;
      // Before the battle a frame shows what can be moved; later it is only for those who are being led.
      if (!loud && !(this.battle?.phase === "deploy" && b.side === this.o.side)) continue;
      next().show(
        b.x + b.pressX,
        b.z + b.pressZ,
        b.angle,
        wide + 0.3,
        deep + 0.3,
        color,
        chosen ? 0.16 : aimed ? 0.12 : 0.04,
        (loud ? 1 : 0.26) * pulse,
        loud ? thick * 1.2 : thick * 0.7,
      );
    }
    for (let i = n; i < this.frames.length; i++) (this.frames[i] as Frame).mesh.visible = false;
    if (this.zone) {
      const { x, y, w, h } = this.zone;
      this.zoneFrame.show(
        x / 100 - this.half,
        y / 100 - this.half,
        0,
        w / 100,
        h / 100,
        sideColors.own,
        0.07,
        0.75,
        thick * 1.4,
        true,
      );
    } else this.zoneFrame.mesh.visible = false;
    this.ways.show(this.lines, Math.max(1, far / 55), this.clock);
    this.standards.begin(this.clock);
    for (const b of this.armies.bodies.values()) {
      if (b.count === 0 || b.gone) continue;
      const flag = this.armies.flagOf(b);
      const { deep } = this.armies.sizeOf(b);
      const [sin, cos] = [Math.sin(b.angle), Math.cos(b.angle)];
      const [x, z] = [b.x + b.pressX - sin * deep * 0.4, b.z + b.pressZ + cos * deep * 0.4];
      this.standards.show(
        b.id,
        x,
        b.lift,
        z,
        this.camera.turn * 0.6 + 0.25,
        flag.cloth,
        flag.edge,
        Math.max(1, Math.min(2.6, far / 62)),
      );
    }
  }

  /** Everything that can be opened before the eye. */
  private walls(): Cutaway[] {
    return [this.town, this.keep].flatMap((x) => (x ? [x.cutaway] : [])).concat(...this.fort.cutaways());
  }

  /** Opens houses and crowns between the camera and the squads. */
  private lookThrough(dt: number): void {
    const eye = this.camera.camera.position;
    const walls = this.walls();
    this.peek -= dt;
    if (this.peek <= 0 || dt === 0) {
      this.peek = 0.1;
      const squads = [...this.armies.bodies.values()]
        // Nobody looks for enemies who run away.
        .filter((b) => b.count > 0 && !b.gone && (b.squad.status !== "fleeing" || b.side === this.o.side))
        .map((b) => {
          const men = b.soldiers.filter((s) => s.state === "alive");
          const step = Math.max(1, Math.floor(men.length / 7));
          return men.filter((_, i) => i % step === 0).map((s) => [s.x, s.z, s.y + 0.8] as const);
        });
      for (const w of walls) w.look(eye, squads);
    }
    for (const w of walls) w.update(dt === 0 || still ? Number.POSITIVE_INFINITY : dt);
    // Leaves have room for a few openings only: the led ones first, then the nearest.
    const seen = [...this.armies.bodies.values()]
      .filter((b) => b.count > 0 && !b.gone && b.lift < 6)
      .map((b) => ({ b, away: eye.distanceTo(this.point.set(b.x, 1, b.z)) - (this.chosen.has(b.id) ? 1000 : 0) }))
      .sort((p, q) => p.away - q.away);
    seeThrough.spots.value.forEach((spot, i) => {
      const b = seen[i]?.b;
      if (!b) spot.w = 0;
      else {
        const { wide, deep } = this.armies.sizeOf(b);
        spot.set(b.x + b.pressX, 1, b.z + b.pressZ, Math.max(4, Math.max(wide, deep)));
      }
    });
  }

  /** The first frame, drawn to the last pixel: shaders are built by then, and nobody sees the field black. */
  first(): void {
    this.frame(0, 0);
    const gl = this.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  /**
   * Draws a frame. `dt` is real seconds, `pace` how much faster the battle runs than the clock on the wall
   * (0 while it is paused: the camera still moves).
   */
  frame(dt: number, pace: number): void {
    // Before the drawing: a canvas of a new size is black until it is drawn again.
    this.adapt(dt);
    this.clock += dt * Math.max(0.25, pace);
    const time = Math.min(dt * pace, 0.25);
    this.camera.update(dt);
    if (time > 0) {
      // Long steps are cut up, or runners would jump over their places.
      const steps = Math.ceil(time / 0.05);
      for (let i = 0; i < steps; i++) this.armies.update(time / steps, this.clock);
      this.shots.update(time);
      this.weather.update(this.battle?.zones ?? [], time);
      this.fires?.update(time);
      this.keep?.update(this.clock, time, this.puffs);
      this.puffs.update(time, this.camera.camera.matrixWorldInverse);
      this.traces?.update(time);
    }
    this.noise.update(this.battle, pace === 0);
    this.ground?.setTime(this.clock);
    this.trees?.setTime(this.clock);
    this.scatter?.setTime(this.clock);
    this.sky.follow(this.camera.camera.position, this.clock);
    this.marks();
    this.lookThrough(dt);
    this.armies.draw(this.camera.camera, this.height * this.sharpness);
    this.tags();
    this.renderer.render(this.scene, this.camera.camera);
  }

  private tags(): void {
    if (!this.onTags) return;
    const list: TagPlace[] = [];
    const eye = this.camera.camera.position;
    const roof = (2 * this.camera.roof) / this.height;
    const floor = this.camera.board > 0 ? (2 * (this.camera.board - 12)) / this.height - 1 : -1.1;
    for (const b of this.armies.bodies.values()) {
      const top = b.lift + Math.min(b.crowd.model.height, 6) + 1.1 + this.camera.distance * 0.012;
      this.point.set(b.x + b.pressX, top, b.z + b.pressZ);
      const away = this.point.distanceTo(eye);
      this.point.project(this.camera.camera);
      const { x, y, z } = this.point;
      list.push({
        id: b.id,
        x: ((x + 1) / 2) * this.width,
        y: ((1 - y) / 2) * this.height,
        away,
        // Under the panels a label would only shine through.
        shown: b.count > 0 && !b.gone && z < 1 && Math.abs(x) < 1.08 && y < 1 - roof && y > floor,
      });
    }
    this.onTags(list, this.farFoe(list));
  }

  private farFoe(list: readonly TagPlace[]): FarPlace | null {
    const from = this.camera.middle;
    const { leads } = this;
    const own = leads ? this.armies.bodies.get(leads.squad) : undefined;
    let best: Body | null = null;
    let least = Number.POSITIVE_INFINITY;
    for (const p of list) {
      const b = this.armies.bodies.get(p.id);
      if (!b || b.side === this.o.side || b.count === 0 || b.gone) continue;
      const seen = p.shown && p.x > 0 && p.x < this.width;
      // Whom the squad was sent at is the one worth finding.
      if (leads?.foe) {
        if (p.id === leads.foe) best = seen ? null : b;
        continue;
      }
      if (seen) return null;
      const near = own ?? from;
      const away = Math.hypot(b.x - near.x, b.z - near.z);
      if (away < least) [best, least] = [b, away];
    }
    if (!best) return null;
    const { roof, covered } = this.camera;
    const box = { left: 62, right: this.width - 62, top: roof + 54, bottom: this.height - Math.max(covered, 60) - 30 };
    const sign = edgeOf(from, best, this.camera.turn, box);
    // How far it is from the squad the player leads or from the own army, not from the middle of the screen.
    const foe = best;
    const gaps = (own ? [own] : [...this.armies.bodies.values()])
      .filter((b) => b.side === this.o.side && b.count > 0 && !b.gone)
      .map((b) => Math.hypot(b.x - foe.x, b.z - foe.z));
    return { id: foe.id, metres: Math.round(Math.min(...gaps, 9990) / 10) * 10, ...sign };
  }

  /**
   * The winners stand together for a photograph, the city behind them. `null` where there is nobody left or no room
   * for it. The battle on the screen is as it was afterwards.
   */
  photo(width: number, height: number): HTMLCanvasElement | null {
    const guests = this.armies.guests(this.o.side, sharesOf);
    const best = [...guests].sort((a, b) => b.body.squad.kills - a.body.squad.kills)[0]?.body;
    const at = best && settingFor(this.grounds(), best, mood.sunFrom);
    if (!best || !at) return null;
    const rng = createRng(guests.length * 31 + best.squad.kills);
    const chance = () => rng.next();
    const stands = rowsOf(guests);
    this.armies.pose(
      guests.map((g, i) => ({
        ...g,
        ...placeOf(at, stands[i] as (typeof stands)[number]),
        y: stands[i]?.up ?? 0,
        // Everybody looks at the eye, nobody exactly.
        yaw: at.turn + (chance() - 0.5) * 0.35,
        clip: g.leads || chance() < 0.6 ? "cheer" : "idle",
        time: chance() * 1.2,
      })),
    );
    const eye = groupEye(at, width, height);
    const flag = this.armies.flagOf(best);
    const mast = flagFor(guests, stands);
    const pole = placeOf(at, mast);
    this.standards.begin(this.clock);
    this.standards.show("photo", pole.x, 0, pole.z, at.turn + mast.turn, flag.cloth, flag.edge, 1.25);
    // Signs of a battle, smoke and houses that were opened for the player are not on it.
    const hidden = [
      this.ways.mesh,
      this.zoneFrame.mesh,
      this.puffs.mesh,
      this.shots.mesh,
      ...this.frames.map((f) => f.mesh),
    ];
    const seen = hidden.map((m) => m.visible);
    for (const m of hidden) m.visible = false;
    for (const w of this.walls()) {
      w.look(eye.position, []);
      w.update(Number.POSITIVE_INFINITY);
    }
    for (const s of seeThrough.spots.value) s.w = 0;
    this.traces?.near(true);
    this.sky.follow(eye.position, this.clock);

    const picture = document.createElement("canvas");
    [picture.width, picture.height] = [width, height];
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.renderer.render(this.scene, eye);
    picture.getContext("2d")?.drawImage(this.renderer.domElement, 0, 0);

    this.traces?.near(false);
    hidden.forEach((m, i) => {
      m.visible = seen[i] as boolean;
    });
    this.renderer.setPixelRatio(this.sharpness);
    this.renderer.setSize(this.width, this.height, false);
    this.frame(0, 0);
    return picture;
  }

  /** The field as a photographer walks over it. */
  private grounds(): Grounds {
    const { map, grid } = this.o;
    const cell = (x: number, z: number) => cellAt(grid, { x: (x + this.half) * 100, y: (z + this.half) * 100 });
    // Eaves of the houses, laid over the squares of the grid once.
    const [tall, proud] = [new Float32Array(grid.n * grid.n), new Uint8Array(grid.n * grid.n)];
    for (const b of map.buildings) {
      const [xs, ys] = [0, 1].map((k) => b.outline.filter((_, i) => i % 2 === k)) as [number[], number[]];
      for (let y = Math.min(...ys); y <= Math.max(...ys); y += cellSize) {
        for (let x = Math.min(...xs); x <= Math.max(...xs); x += cellSize) {
          const c = cellAt(grid, { x, y });
          if (grid.ground[c] !== ground.building || (tall[c] as number) >= b.height / 10) continue;
          tall[c] = b.height / 10;
          proud[c] = b.kind === "house" || b.kind === "large" ? 0 : 1;
        }
      }
    }
    const shut = new Uint8Array(grid.n * grid.n);
    shut.forEach((_, c) => {
      shut[c] = solid(grid, c) || grid.ground[c] === ground.water ? 1 : 0;
    });
    for (const { x, z, scale } of this.woods) {
      for (const dx of [-1, 0, 1])
        for (const dz of [-1, 0, 1]) shut[cell(x + dx * 2.4 * scale, z + dz * 2.4 * scale)] = 1;
    }
    return {
      half: this.half,
      free: (x, z) => shut[cell(x, z)] === 0,
      tall: (x, z) => tall[cell(x, z)] as number,
      proud: (x, z) => proud[cell(x, z)] === 1,
    };
  }

  /** Too few frames for a while: draw fewer pixels, then plainer figures. The battle stays smooth. */
  private adapt(dt: number): void {
    this.slow += dt > 1 / 26 ? dt : -dt * 0.7;
    this.slow = Math.max(-2, Math.min(3, this.slow));
    if (this.slow < 2.4) return;
    this.slow = 0;
    if (this.sharpness <= 1) {
      this.armies.thrift = Math.min(3, this.armies.thrift * 1.5);
      return;
    }
    this.sharpness = Math.max(1, this.sharpness * 0.82);
    this.renderer.setPixelRatio(this.sharpness);
    this.renderer.setSize(this.width, this.height, false);
  }

  get info(): { triangles: number; calls: number; sharpness: number } {
    const { triangles, calls } = this.renderer.info.render;
    return { triangles, calls, sharpness: this.sharpness };
  }

  set background(color: string) {
    this.scene.background = new Color(color);
  }

  dispose(): void {
    this.onTags = null;
    this.noise.dispose();
    this.camera.dispose();
    this.armies.dispose();
    this.fort.dispose();
    this.town?.dispose();
    this.keep?.dispose();
    this.trees?.dispose();
    this.scatter?.dispose();
    this.traces?.dispose();
    this.fires?.dispose();
    this.ground?.dispose();
    this.puffs.dispose();
    this.shots.dispose();
    this.standards.dispose();
    this.ways.dispose();
    this.zoneFrame.dispose();
    for (const f of this.frames) f.dispose();
    this.sky.dispose();
    this.renderer.dispose();
  }
}
