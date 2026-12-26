import { type PlayerNation, sameWalls, type WallsView } from "@atlas/shared";
import {
  ACESFilmicToneMapping,
  type Group,
  type Mesh,
  PCFShadowMap,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import type { Vec } from "../battle3d/shape";
import { seeThrough } from "../battle3d/sight";
import { createTrees, type Trees } from "../battle3d/trees";
import { type Frame, TownCamera } from "./camera";
import { ChosenMarks } from "./chosen";
import { commonMakers, cottage } from "./common";
import { createForest, type Forest } from "./forest";
import { Green } from "./green";
import { createEarth, type Earth } from "./ground";
import type { Hour } from "./hour";
import { LampLight } from "./lamps";
import { createLand, type Land, pondLevel } from "./land";
import { Life, plainToSee, type Somebody, speck } from "./life";
import { nationMakers } from "./nations";
import { housePlaces, treesOf } from "./nature";
import { type Cut, drop, Paints, Stuff } from "./paints";
import {
  arrival,
  descent,
  gate,
  green,
  greenLook,
  heights,
  type Look,
  mill as millPlace,
  overview,
  type PlotName,
  plotOf,
  plots,
  standing,
  styles,
  table,
} from "./plan";
import { eyeFor, portraitEye, type Sitter } from "./portrait";
import { Presents } from "./presents";
import { createSky, type Sky } from "./sky";
import { buildBridge, buildWalls, type Fresh, whole } from "./walls";
import { emptyPlot, mill, scaffold, wreck } from "./works";

/** What the town has to know about one building. */
export interface HouseState {
  id: string;
  /** 0: the place is empty. */
  level: number;
  /** The next level is being built: from when to when, milliseconds of the game. */
  works: { from: number; until: number } | null;
  /** Broken in a siege. */
  hurt: boolean;
}

/** Whose words hang over the town: a thing of the green by its place, a person, or a house by its roof. */
export type Speaker = number | Somebody | Vector3;

export interface TagPlace {
  id: string;
  /** Pixels on the canvas: over the roof, whatever stands there now. */
  x: number;
  y: number;
  /** Metres from the eye. */
  away: number;
  /** Before the eye, though it may be beyond the edge of the picture. */
  ahead: boolean;
}

export interface TownOptions {
  canvas: HTMLCanvasElement;
  nation: PlayerNation;
  hour: Hour;
  /** Fewer trees and smaller shadows: phones and computers without a graphics card. */
  plain: boolean;
  /** The time of the game, milliseconds. */
  now: () => number;
}

interface House {
  state: HouseState;
  plot: PlotName;
  at: Vector3;
  /** The house itself, whole or cut at the height the work has reached. */
  body: Group | null;
  /** Scaffolding, or the stakes of an empty place. */
  around: Group | null;
  step: number;
  rising: { cut: Cut; paints: Paints } | null;
  /** The way of a finished house out of the ground: seconds gone. */
  birth: number | null;
}

/** New walls on their way out of the ground. */
interface Climb {
  cut: Cut;
  paints: Paints;
  body: Group;
  spots: readonly Vec[];
  /** From the lowest foot to the highest flag. */
  low: number;
  high: number;
  /** Seconds gone. */
  birth: number;
}

const makers = { ...commonMakers, ...nationMakers };
/** From so far one sees a light in a window, metres. */
const homely = 46;
/** A finger covers so much of the ground, metres for every metre of distance. */
const finger = 0.02;
/** The eye comes so near to a speck that has been called: they become as tall as this, pixels. */
const closer = 46;
/** Buildings this town knows how to draw. */
export const canDraw = (id: string): boolean => plotOf[id] !== undefined && makers[id] !== undefined;

/** The work is drawn in this many steps; the walls between them rise smoothly. */
const steps = 14;
const birthSeconds = 3.4;
/** So much of what comes out of the ground is seen after `t` of the time, both 0..1. */
const risen = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));
/** The tallest flag over the walls of a town hall of this level, metres. */
const flags = [13, 13, 17, 23];
const houseCounts = [0, 9, 19, 30];
const walkerCounts = [3, 6, 11, 17];

const tallOf = (plot: PlotName, level: number): number => {
  const { tall } = plots[plot];
  return tall[Math.min(level, tall.length - 1)] as number;
};

/**
 * The town of a player: a hill over a river with walls around it. Buildings appear on their places, grow with
 * every level and stand in scaffolding while the masons work. It knows nothing of the server: the page gives it
 * the state of the buildings and gets back what the player has touched.
 */
export class TownScene {
  readonly camera: TownCamera;
  readonly land: Land;
  /** The player touched a building, an empty place or the walls. */
  onPick: ((id: string | null) => void) | null = null;
  onTags: ((tags: TagPlace[]) => void) | null = null;
  /** A thing of the green was touched, or an empty place of it while things are being placed. */
  onPlace: ((place: number) => void) | null = null;
  /** The table with the presents of guests was touched. */
  onTable: (() => void) | null = null;
  /** Somebody of the town has been touched: the figure keeps moving, so its words follow it (`overHead`). */
  onSomebody: ((somebody: Somebody) => void) | null = null;
  /** A small house where people simply live was touched: somebody looks out of the window. */
  onHome: ((window: Vector3) => void) | null = null;
  /** A house has just come out of the ground. */
  onBorn: ((id: string) => void) | null = null;
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private sky: Sky;
  private light: LampLight;
  private earth!: Earth;
  private trees!: Trees;
  private forest!: Forest;
  private paints!: Paints;
  private life!: Life;
  private green!: Green;
  private words: readonly string[] = [];
  private presents!: Presents;
  /** The things of the green are being placed now. */
  private arranging = false;
  private houses = new Map<string, House>();
  /** Walls, the houses of townspeople and the bridge: they follow the town hall. */
  private rest: { walls: Group | null; homes: Group | null; level: number } = { walls: null, homes: null, level: -1 };
  /** What stands of the walls. */
  private walls: WallsView = whole;
  private climb: Climb | null = null;
  private homes: ReturnType<typeof housePlaces>;
  private marks: ChosenMarks;
  private chosen: string | null = null;
  private size = { w: 1, h: 1 };
  private sharpness = 1;
  private slow = 0;
  private clock = 0;
  private shadowIn = 0;
  private point = new Vector3();
  private gone = false;

  constructor(private readonly o: TownOptions) {
    this.land = createLand(o.nation === "volnytsia");
    const renderer = new WebGLRenderer({ canvas: o.canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer = renderer;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    this.camera = new TownCamera(o.canvas, this.land.heightAt);
    this.camera.onTap = (x, y) => this.tap(x, y);
    // Trees of the battlefield open up in front of squads; here is nobody to look for.
    for (const s of seeThrough.spots.value) s.w = 0;
    this.sky = this.makeSky(o.hour);
    this.light = new LampLight(this.sky.look.lamps);
    this.homes = housePlaces(this.land, houseCounts[3] as number);
    // No place of the town lies lower than the pond: the marks stay over its water.
    this.marks = new ChosenMarks((x, z) => Math.max(this.land.heightAt(x, z), pondLevel));
    this.scene.add(this.marks.mesh);
  }

  private makeSky(hour: Hour): Sky {
    return createSky(this.renderer, this.scene, hour, { reach: 118, shadowPixels: this.o.plain ? 2048 : 4096 });
  }

  /** Builds the land and the town. `onStep` gets 0..1. */
  async prepare(
    states: readonly HouseState[],
    things: ReadonlyArray<string | null>,
    presents: readonly string[],
    onStep: (share: number) => void = () => undefined,
  ): Promise<void> {
    const { nation, plain } = this.o;
    const breath = () => new Promise((r) => setTimeout(r));
    onStep(0.05);
    await breath();
    this.earth = await createEarth(this.land, this.light, plain);
    this.scene.add(this.earth.group);
    onStep(0.35);
    await breath();
    this.paints = await Paints.load(this.sky.look.lamps, this.light);
    this.life = new Life({ ...this.o, land: this.land, paints: this.paints, light: this.light });
    this.life.onPlanted = () => this.shadows();
    this.scene.add(this.life.group);
    this.green = new Green(this.land, this.paints, styles[nation]);
    this.green.words = this.words;
    this.green.onSettled = () => this.shadows();
    this.scene.add(this.green.group);
    this.presents = new Presents(this.land, this.paints);
    this.presents.onSettled = () => this.shadows();
    this.scene.add(this.presents.group);
    const taken = this.homes.map((h) => [h.x, h.z, h.size * 4.6] as const);
    const woods = treesOf(this.land, nation, taken, plain ? 0.6 : 1);
    this.trees = await createTrees(woods.near);
    this.scene.add(this.trees.group);
    onStep(0.5);
    await breath();
    this.forest = await createForest(this.renderer, woods.far);
    this.scene.add(this.forest.mesh);
    this.scenery();
    onStep(0.6);
    await breath();
    for (const s of states) this.settle(s, false);
    this.stand(things, false);
    this.lay(presents, false);
    this.follow(false);
    this.life.settle();
    onStep(0.85);
    await breath();
    if (this.gone) return;
    this.shadows();
    await this.renderer.compileAsync(this.scene, this.camera.camera);
    this.camera.look(this.whole.x, this.whole.z, this.whole, true, 0);
    this.camera.onCut = () => this.camera.look(this.whole.x, this.whole.z, this.whole, false, 0);
    onStep(1);
  }

  /** Things that never change: the bridge, the mill, the steps of the green. */
  private scenery(): void {
    const style = styles[this.o.nation];
    const s = new Stuff();
    buildBridge(s, this.land, style);
    this.scene.add(this.paints.build(s));
    this.life.set("bridge", s.extras);
    const g = new Stuff();
    Green.build(g);
    this.scene.add(this.paints.build(g));
    this.life.set("green", g.extras);
    const m = new Stuff();
    mill(m, style);
    const body = this.paints.build(m);
    const y = this.land.heightAt(millPlace.x, millPlace.z);
    body.position.set(millPlace.x, y, millPlace.z);
    body.rotation.y = millPlace.yaw;
    this.scene.add(body);
    this.life.set("mill", m.extras, { x: millPlace.x, y, z: millPlace.z, yaw: millPlace.yaw });
  }

  /**
   * The new state of the buildings. What has grown since the last time comes out of the ground before your eyes;
   * the answer names it.
   */
  sync(states: readonly HouseState[]): string[] {
    let changed = false;
    const born: string[] = [];
    for (const s of states) {
      const old = this.houses.get(s.id)?.state.level;
      if (old !== undefined && s.level > old) born.push(s.id);
      changed = this.settle(s, true) || changed;
    }
    changed = this.follow(true) || changed;
    if (changed) {
      this.life.settle();
      this.shadows();
    }
    return born;
  }

  /** What to write on the arrows of the signpost; said before the town is prepared. */
  write(words: readonly string[]): void {
    this.words = words;
  }

  /** What stood of the walls when the player was here the last time; said before the town is prepared. */
  recall(walls: WallsView): void {
    this.walls = walls;
  }

  /** The walls as they are now. What is new comes out of the ground; says whether there is anything new. */
  setWalls(walls: WallsView): boolean {
    if (sameWalls(this.walls, walls)) return false;
    const since = this.walls;
    this.walls = walls;
    this.enclose(since);
    this.life.settle();
    this.shadows();
    return this.climb !== null;
  }

  /** What the owner has put on the green, by place. */
  setThings(things: ReadonlyArray<string | null>): void {
    if (!this.stand(things, true)) return;
    this.life.settle();
    this.shadows();
  }
  private stand(things: ReadonlyArray<string | null>, live: boolean): boolean {
    if (!this.green.set(things, live)) return false;
    for (const { id, extras, ...where } of this.green.extras()) this.life.set(id, extras, where);
    return true;
  }

  /** Presents of guests on the table, the latest first. */
  setPresents(presents: readonly string[]): void {
    if (!this.lay(presents, true)) return;
    this.life.settle();
    this.shadows();
  }
  private lay(presents: readonly string[], live: boolean): boolean {
    if (!this.presents.set(presents, live)) return false;
    this.life.set("table", this.presents.extras, this.presents.where);
    return true;
  }
  /** The eye comes to the table. */
  toTable(): void {
    this.chosen = null;
    this.camera.look(table.x, table.z, { far: this.tall ? 17 : 14, turn: table.yaw, lean: 0.4 }, false, 1.6);
  }

  /** Things are placed now: the eye hangs over the green and empty places show themselves. `null`: no more. */
  arrange(place: number | null): void {
    const begins = place !== null && !this.arranging;
    this.arranging = place !== null;
    this.green.choose(this.arranging, place);
    if (begins) {
      this.chosen = null;
      this.camera.look(greenLook.x, greenLook.z, greenLook, false, 1);
    }
  }

  /** A touch on a thing: the eye comes near, the thing answers. */
  visit(place: number): void {
    if (this.green.at(place) === null) return;
    const [x, z] = this.green.where(place);
    const turn = x < green.x ? 0.3 : -0.3;
    // Names have to be read, the rest is only looked at.
    if (this.green.written(place)) this.camera.look(x, z, { far: this.tall ? 13 : 11, turn, lean: 0.16 }, false, 1.5);
    else if (this.camera.distance > 40) {
      this.camera.look(x, z, { far: this.tall ? 25 : 21, turn, lean: 0.3 }, false, 1.8);
    }
    this.green.touch(place, this.life.puffs);
  }

  /** Where on the canvas the top of a thing is, pixels; `null` behind the eye. */
  over(place: number): { x: number; y: number } | null {
    const { x, y, z } = this.green.over(place, this.point).project(this.camera.camera);
    return z < 1 ? { x: ((x + 1) / 2) * this.size.w, y: ((1 - y) / 2) * this.size.h } : null;
  }

  /** The same over the head of somebody, or over a roof. */
  overHead(who: Exclude<Speaker, number>): { x: number; y: number } | null {
    const top = who instanceof Vector3 ? this.point.copy(who) : this.life.headOf(who.at, this.point);
    const { x, y, z } = top.project(this.camera.camera);
    return z < 1 ? { x: ((x + 1) / 2) * this.size.w, y: ((1 - y) / 2) * this.size.h } : null;
  }

  /** A picture of the green with the town over it: nothing but the things, no rings of empty places. */
  snap(width: number, height: number): HTMLCanvasElement {
    // From over the wall: the things in front, the dome of the hall under the upper edge, the foot is left to words.
    const eye = new PerspectiveCamera(75, width / height, 0.5, 2000);
    eye.position.set(green.x, heights.low + 18, 66);
    eye.rotation.x = -0.39;
    eye.setViewOffset(width, height, 0, 0.06 * height, width, height);
    return this.photograph(eye, width, height);
  }

  /** A picture of whoever speaks, from near, with the town behind them. */
  portrait(of: Speaker, width: number, height: number): HTMLCanvasElement {
    const sitter = this.sitterOf(of);
    const bodies = [...this.houses.values()].map((h) => h.body);
    const solid = [...bodies, this.rest.homes, this.rest.walls, this.trees.group, ...this.life.leaves].filter(
      (g) => g !== null,
    );
    const person = typeof of === "object" && "who" in of ? of.at : null;
    const open = (from: Vector3, to: Vector3) => {
      if (this.life.between(to, from, person)) return false;
      const way = to.clone().sub(from);
      const long = way.length();
      return new Raycaster(from, way.normalize(), 0.05, long).intersectObjects(solid, true).length === 0;
    };
    const { eye, turn } = eyeFor(sitter, open, this.land.heightAt);
    const back = person && this.life.pose(person, turn);
    const picture = this.photograph(portraitEye(sitter, eye, width, height), width, height);
    back?.();
    return picture;
  }

  /** Where they stand and how tall they are. The eye likes to have the hall on the hill behind them. */
  private sitterOf(of: Speaker): Sitter {
    const front = (x: number, z: number) => Math.atan2(x - plots.crown.x, z - plots.crown.z);
    if (typeof of === "number") {
      const [x, z] = this.green.where(of);
      const y = this.land.heightAt(x, z);
      return { x, y, z, tall: Math.max(1, this.green.over(of, this.point).y - y), front: front(x, z), before: 1 };
    }
    if (of instanceof Vector3) {
      const home = this.homes.find((h) => h.x === of.x && h.z === of.z);
      const { x, z } = of;
      const y = this.land.heightAt(x, z);
      // The door and the lit window are what it is about, not the thatch.
      return { x, y, z, tall: (of.y - y) * 0.55, front: home?.yaw ?? front(x, z), before: 4.6 * (home?.size ?? 1) };
    }
    const { x, y, z } = of.at;
    return { x, y, z, tall: this.life.tallOf(of.at), front: front(x, z) };
  }

  /** What an eye of its own sees, once: nothing but the town, no marks and no rings of empty places. */
  private photograph(eye: PerspectiveCamera, width: number, height: number): HTMLCanvasElement {
    const picture = document.createElement("canvas");
    [picture.width, picture.height] = [width, height];
    this.green.bare(true);
    this.marks.mesh.visible = false;
    // People are drawn as finely as this eye makes them out.
    this.life.update(0, this.clock, { camera: eye }, height);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.renderer.render(this.scene, eye);
    picture.getContext("2d")?.drawImage(this.renderer.domElement, 0, 0);
    this.green.bare(false);
    this.marks.mesh.visible = true;
    this.life.update(0, this.clock, this.camera, this.size.h);
    this.renderer.setPixelRatio(this.sharpness);
    this.renderer.setSize(this.size.w, this.size.h, false);
    this.renderer.render(this.scene, this.camera.camera);
    return picture;
  }

  /** Brings one building to its state. Says whether anything has changed. */
  private settle(state: HouseState, live: boolean): boolean {
    if (!canDraw(state.id)) return false;
    let house = this.houses.get(state.id);
    const before = house?.state;
    const step = this.stepOf(state);
    const same =
      before &&
      before.level === state.level &&
      before.hurt === state.hurt &&
      (before.works === null) === (state.works === null) &&
      house?.step === step;
    if (house && same) {
      house.state = state;
      return false;
    }
    if (!house) {
      const plot = plotOf[state.id] as PlotName;
      const { x, z } = plots[plot];
      const at = new Vector3(x, this.land.heightAt(x, z), z);
      house = { state, plot, at, body: null, around: null, step: -1, rising: null, birth: null };
      this.houses.set(state.id, house);
    }
    const grown = live && before !== undefined && state.level > before.level;
    house.state = state;
    house.step = step;
    this.raise(house, grown);
    return true;
  }

  private stepOf({ works }: HouseState): number {
    return works ? Math.floor(this.shareOf(works) * steps) : -1;
  }
  private shareOf(works: { from: number; until: number }): number {
    return Math.min(1, Math.max(0, (this.o.now() - works.from) / Math.max(1, works.until - works.from)));
  }

  /** Metres of the new house that already stand. */
  private grownTo(house: House): number {
    const { works, level } = house.state;
    if (!works) return tallOf(house.plot, level);
    return 0.7 + (tallOf(house.plot, level + 1) - 1) * this.shareOf(works) * 0.92;
  }

  /** Draws a building anew. */
  private raise(house: House, grown: boolean): void {
    const { state, plot } = house;
    const style = styles[this.o.nation];
    const place = plots[plot];
    const { at } = house;
    for (const g of [house.body, house.around]) if (g) drop(g);
    house.body = house.around = null;
    house.rising?.paints.dispose();
    house.rising = null;
    house.birth = null;
    const stand = (stuff: Stuff, paints: Paints): Group => {
      const g = paints.build(stuff);
      g.position.copy(at);
      g.rotation.y = place.yaw;
      this.scene.add(g);
      return g;
    };
    const where = { x: at.x, y: at.y, z: at.z, yaw: place.yaw };
    const coming = state.level === 0 && state.works !== null;
    const extras = new Stuff().extras;
    if (state.level > 0 || coming) {
      const stuff = new Stuff();
      (makers[state.id] as (typeof makers)[string])(stuff, Math.max(1, state.level), style);
      if (state.hurt) wreck(stuff, place);
      if (coming || grown) {
        const cut: Cut = { top: { value: at.y + (coming ? this.grownTo(house) : 0) } };
        house.rising = { cut, paints: this.paints.rising(cut) };
      }
      house.body = stand(stuff, house.rising?.paints ?? this.paints);
      if (!coming) mergeExtras(extras, stuff.extras);
      if (grown) {
        house.birth = 0;
        this.life.thud(at.x, at.y, at.z, place.reach);
      }
    }
    if (state.works) {
      const stuff = new Stuff();
      const share = this.shareOf(state.works);
      const high = coming ? this.grownTo(house) : Math.max(2, tallOf(plot, state.level) * (0.15 + 0.35 * share));
      scaffold(stuff, place, coming ? Math.min(11, high * 0.72) : Math.min(6.5, high * 0.5), style);
      house.around = stand(stuff, this.paints);
      mergeExtras(extras, stuff.extras);
    } else if (state.level === 0) {
      const stuff = new Stuff();
      emptyPlot(stuff, place, style);
      house.around = stand(stuff, this.paints);
      mergeExtras(extras, stuff.extras);
    }
    this.life.set(state.id, extras, where);
  }

  /** Walls, townspeople and their houses follow the town hall. */
  private follow(live: boolean): boolean {
    const level = Math.max(0, Math.min(3, this.houses.get("town-hall")?.state.level ?? 1));
    if (level === this.rest.level) return false;
    if (this.rest.homes) drop(this.rest.homes);
    const homes = new Stuff();
    this.homes.slice(0, houseCounts[level]).forEach((h, i) => {
      cottage(homes, styles[this.o.nation], h, i);
    });
    this.rest.level = level;
    this.rest.homes = this.paints.build(homes);
    this.scene.add(this.rest.homes);
    this.life.set("homes", homes.extras);
    this.enclose();
    this.life.crowd(Math.round((walkerCounts[level] as number) * (this.o.plain ? 0.7 : 1)));
    if (live) this.life.thud(gate.x, heights.low, gate.z, 9);
    return true;
  }

  /** Draws the ring round the town. What was not there yet `since` then begins to come out of the ground. */
  private enclose(since?: WallsView): void {
    if (this.rest.walls) drop(this.rest.walls);
    this.climb?.paints.dispose();
    this.climb = null;
    const level = Math.max(1, this.rest.level);
    const s = new Stuff();
    const fresh: Fresh | undefined = since && { since, s: new Stuff(), spots: [] };
    buildWalls(s, this.land, level, styles[this.o.nation], this.walls, fresh);
    const ring = this.paints.build(s);
    if (fresh?.spots[0]) {
      const { spots } = fresh;
      const low = Math.min(...spots.map(([, y]) => y)) - 1;
      const high = Math.max(...spots.map(([, y]) => y)) + (flags[level] as number);
      const cut: Cut = { top: { value: low } };
      const paints = this.paints.rising(cut);
      const body = paints.build(fresh.s);
      ring.add(body);
      mergeExtras(s.extras, fresh.s.extras);
      this.climb = { cut, paints, body, spots, low, high, birth: 0 };
      this.life.thud(...(spots[0] as Vec), 9);
    }
    this.rest.walls = ring;
    this.scene.add(ring);
    this.life.set("walls", s.extras);
  }

  /** Another hour of the day over the same town. */
  setHour(hour: Hour): void {
    if (hour === this.sky.hour) return;
    this.o.hour = hour;
    this.sky.dispose();
    this.sky = this.makeSky(hour);
    this.light.relight(this.sky.look.lamps);
    this.paints.relight(this.sky.look.lamps);
    this.life.setHour(hour);
    this.life.settle();
    this.shadows();
  }
  get hour(): Hour {
    return this.sky.hour;
  }

  private shadows(): void {
    this.sky.sun.shadow.needsUpdate = true;
  }

  // ---------- The eye ----------

  /** The house that is asked for now: the look at the whole town takes it in. */
  toward: string | null = null;

  /** Hangs over one building with its neighbours in sight, or over the whole town. */
  focus(id: string | null): void {
    this.chosen = id;
    const plot = id ? plots[plotOf[id] as PlotName] : null;
    if (!plot) {
      this.camera.look(this.whole.x, this.whole.z, this.whole, false, 0);
      return;
    }
    this.marks.lay(plot);
    const level = this.houses.get(id as string)?.state.level ?? 0;
    this.camera.look(
      plot.x,
      plot.z,
      this.tall ? { ...plot.look, far: plot.look.far * 1.5, lean: Math.max(0.42, plot.look.lean) } : plot.look,
      false,
      Math.min(9, tallOf(plotOf[id as string] as PlotName, level) * 0.36),
    );
  }

  /** Looks at the gate: the way to the fortifications. */
  toGate(): void {
    this.chosen = null;
    this.camera.look(gate.x, gate.z - 4, { far: 62, turn: 0.18, lean: 0.3 }, false, 5);
  }

  private get tall(): boolean {
    return this.size.w < this.size.h * 0.8;
  }

  /** The whole town on this screen: on a tall one from farther away and from higher up, the gate at the bottom. */
  private get whole(): Look & { x: number; z: number } {
    const plot = this.toward && this.tall ? plots[plotOf[this.toward] as PlotName] : null;
    // A narrow screen does not hold the whole town: the house that is asked for now must stand in the picture.
    return plot ? { ...standing, x: standing.x + (plot.x - standing.x) * 0.55 } : this.tall ? standing : overview;
  }

  private end(): Frame {
    const { x, z } = this.whole;
    const { far, turn, lean } = this.camera.framed(this.whole);
    const y = this.land.heightAt(x, z);
    const [out, up] = [Math.cos(lean) * far, Math.sin(lean) * far];
    return { eye: [x + Math.sin(turn) * out, y + up, z + Math.cos(turn) * out], look: [x, y, z] };
  }

  /** The first look at the town: from the far bank over the river. */
  arrive(done?: () => void): void {
    this.camera.fly([...arrival, this.end()], 7, () => {
      // Whoever stops the way in half-way is over the river behind the trees: the eye goes on to the town.
      this.focus(null);
      done?.();
    });
  }

  /** A flight round and through the town, as a falcon sees it. */
  tour(done?: () => void): void {
    const { low, middle, crown } = heights;
    this.chosen = null;
    this.camera.fly(
      [
        this.camera.here(),
        ...descent,
        { eye: [16.2, low + 3.6, 92], look: [13.6, low + 2.6, 56] },
        { eye: [14.2, low + 2.5, 70], look: [13.4, low + 3, 46] },
        { eye: [13.4, low + 3.6, 52], look: [24, low + 5, 26] },
        { eye: [25, low + 9, 34], look: [14, middle + 3, 6] },
        { eye: [30, middle + 7, 16], look: [2, middle + 5, -6] },
        { eye: [20, middle + 12, -4], look: [0, crown + 6, -30] },
        { eye: [27, crown + 14, -34], look: [0, crown + 9, -32] },
        { eye: [4, crown + 24, -62], look: [-4, crown + 6, -24] },
        { eye: [-36, crown + 14, -50], look: [-22, middle + 4, -8] },
        { eye: [-50, middle + 12, -18], look: [-46, low + 3, 14] },
        { eye: [-62, low + 15, 24], look: [-38, low + 3, 34] },
        { eye: [-50, low + 14, 62], look: [-10, low + 3, 40] },
        { eye: [-6, low + 20, 66], look: [38, low + 3, 34] },
        { eye: [34, low + 26, 72], look: [44, low + 3, 24] },
        { eye: [88, low + 34, 78], look: [20, middle, 6] },
        this.end(),
      ],
      46,
      done,
    );
  }

  private tap(x: number, y: number): void {
    const place = this.green.hit(this.camera.rayAt(x, y), finger);
    if (place !== null) this.onPlace?.(place);
    else if (!this.arranging && this.presents.hit(this.camera.rayAt(x, y), finger)) this.onTable?.();
    else {
      const near = this.call(x, y, finger, plainToSee);
      if (near) this.onSomebody?.(near);
      else this.tapFar(x, y, this.arranging ? null : this.pick(x, y));
    }
  }

  /** Nobody stands plainly under the finger: a house is meant, or somebody who is only a speck on the road. */
  private tapFar(x: number, y: number, house: string | null): void {
    // In the yard of a house that is already open whoever is there is meant: the house has nothing more to say.
    const far = house === null || house === this.chosen ? this.call(x, y, finger * 1.7, speck) : null;
    if (far) {
      if (!this.arranging) this.camera.peek(far.at.x, far.at.z, (far.at.tall ?? speck) / closer);
      this.onSomebody?.(far);
      return;
    }
    if (this.arranging) return;
    const home = house === null ? this.homeAt(x, y) : null;
    if (home) this.onHome?.(home);
    else this.onPick?.(house);
  }

  /** The roof of the small house under a finger; the eye bends down to it. */
  private homeAt(x: number, y: number): Vector3 | null {
    const hit = this.rest.homes && this.camera.rayAt(x, y).intersectObject(this.rest.homes, true)[0];
    if (!hit) return null;
    const near = (h: { x: number; z: number }) => Math.hypot(h.x - hit.point.x, h.z - hit.point.z);
    const [home] = [...this.homes].sort((a, b) => near(a) - near(b));
    if (!home) return null;
    if (this.camera.distance > homely) this.camera.peek(home.x, home.z, homely / this.camera.distance);
    return new Vector3(home.x, this.land.heightAt(home.x, home.z) + 5.4 * home.size, home.z);
  }

  private call(x: number, y: number, thick: number, least: number): Somebody | null {
    return this.life.touch(this.camera.rayAt(x, y), thick, least, (far) => this.wallBefore(x, y, far));
  }

  /** Whether a house stands between the eye and a place so many metres away under a finger. */
  private wallBefore(x: number, y: number, far: number): boolean {
    const ray = this.camera.rayAt(x, y);
    const bodies = [...this.houses.values()].flatMap((h) => (h.body ? [h.body] : []));
    return ray
      .intersectObjects(this.rest.homes ? [...bodies, this.rest.homes] : bodies, true)
      .some((hit) => hit.distance < far);
  }

  /** What is under a finger: a building, its place, or the walls. */
  private pick(x: number, y: number): string | null {
    const ray = this.camera.rayAt(x, y);
    let [best, near] = [null as string | null, Number.POSITIVE_INFINITY];
    for (const [id, h] of this.houses) {
      for (const g of [h.body, h.around]) {
        const hit = g && ray.intersectObject(g, true)[0];
        if (hit && hit.distance < near) [best, near] = [id, hit.distance];
      }
    }
    // Walls hide nobody from a finger: what stands behind them can still be touched.
    const home = this.rest.homes && ray.intersectObject(this.rest.homes, true)[0];
    if (home && home.distance < near) [best, near] = [null, home.distance];
    // Down along the ray to the ground: a place is chosen by its soil too, and a finger is thick.
    const { origin, direction } = ray.ray;
    for (let d = 4; d < Math.min(near, 420); d += 1.2) {
      this.point.copy(direction).multiplyScalar(d).add(origin);
      if (this.point.y > this.land.heightAt(this.point.x, this.point.z)) continue;
      best = null;
      break;
    }
    if (best) return best;
    if (near < Number.POSITIVE_INFINITY) this.point.copy(direction).multiplyScalar(near).add(origin);
    let gap = 1.5;
    for (const [id, h] of this.houses) {
      const p = plots[h.plot];
      const away = Math.hypot(this.point.x - p.x, this.point.z - p.z) - p.reach;
      if (away < gap && Math.abs(this.point.y - h.at.y) < 5) [best, gap] = [id, away];
    }
    return best;
  }

  resize(width: number, height: number, density: number): void {
    this.size = { w: width, h: height };
    this.sharpness = Math.min(density, 2);
    this.renderer.setPixelRatio(this.sharpness);
    this.renderer.setSize(width, height, false);
    this.camera.resize(width, height);
  }

  // ---------- Every frame ----------

  frame(dt: number): void {
    this.clock += dt;
    this.adapt(dt);
    this.camera.update(dt);
    this.sky.follow(this.camera.camera.position, this.clock);
    this.earth.setTime(this.clock);
    this.trees.setTime(this.clock);
    this.grow(dt);
    this.life.update(dt, this.clock, this.camera, this.size.h);
    this.green.update(dt, this.clock, this.life.puffs);
    this.presents.update(dt, this.life.puffs);
    this.marks.update(dt, this.chosen !== null);
    this.tags();
    this.renderer.render(this.scene, this.camera.camera);
  }

  /** Walls that rise: by the minute while the masons work, at once when they are done. */
  private grow(dt: number): void {
    this.shadowIn -= dt;
    let [again, moving] = [false, false];
    for (const h of this.houses.values()) {
      if (h.state.works && this.stepOf(h.state) !== h.step) {
        h.step = this.stepOf(h.state);
        this.raise(h, false);
        again = true;
      }
      if (!h.rising) continue;
      if (h.birth === null) {
        h.rising.cut.top.value = h.at.y + this.grownTo(h);
        continue;
      }
      h.birth += dt;
      moving = true;
      const t = Math.min(1, h.birth / birthSeconds);
      const tall = tallOf(h.plot, h.state.level) + 3;
      h.rising.cut.top.value = h.at.y + tall * risen(t);
      if (t < 0.8 && Math.floor(h.birth * 5) !== Math.floor((h.birth - dt) * 5)) {
        const a = h.birth * 9;
        const r = plots[h.plot].reach * 0.6;
        const [x, z] = [h.at.x + Math.sin(a) * r, h.at.z + Math.cos(a) * r];
        this.life.puffs.burst("dust", 3, x, h.rising.cut.top.value - 0.6, z, 1.6, 1.1);
        this.life.puffs.burst("splinter", 2, x, h.rising.cut.top.value, z, 2.4, 1);
      }
      if (t < 1) continue;
      // It stands. From now on it wears the common materials.
      if (h.body) this.paints.dress(h.body, h.rising.paints);
      h.rising.paints.dispose();
      h.rising = null;
      h.birth = null;
      this.life.puffs.burst("spark", 26, h.at.x, h.at.y + tall * 0.8, h.at.z, 5, 1.6);
      this.shadows();
      this.onBorn?.(h.state.id);
    }
    if (this.climb) {
      moving = true;
      this.climbOn(this.climb, dt);
    }
    if (again) this.life.settle();
    // Shadows cost as much as the picture: while something moves, twice a second is enough.
    if (again || (moving && this.shadowIn <= 0)) {
      this.shadowIn = 0.5;
      this.shadows();
    }
  }

  private climbOn(w: Climb, dt: number): void {
    const before = w.birth;
    w.birth += dt;
    const t = Math.min(1, w.birth / birthSeconds);
    w.cut.top.value = w.low + (w.high - w.low) * risen(t);
    if (t < 0.8 && Math.floor(w.birth * 9) !== Math.floor(before * 9)) {
      // Now here, now there along the ring.
      const [x, y, z] = w.spots[Math.floor(w.birth * 9 * 5) % w.spots.length] as Vec;
      this.life.puffs.burst("dust", 4, x, y + 0.6, z, 3.4, 1.2);
      this.life.puffs.burst("splinter", 2, x, y + 2, z, 3, 1);
    }
    if (t < 1) return;
    this.paints.dress(w.body, w.paints);
    w.paints.dispose();
    this.climb = null;
    for (const [x, y, z] of w.spots) this.life.puffs.burst("spark", 5, x, y + 4, z, 3, 1.4);
    this.shadows();
  }

  private tags(): void {
    if (!this.onTags) return;
    const list: TagPlace[] = [];
    const eye = this.camera.camera.position;
    for (const [id, h] of this.houses) {
      const tall = h.state.level === 0 && h.state.works ? this.grownTo(h) : tallOf(h.plot, h.state.level);
      this.point.set(h.at.x, h.at.y + Math.max(3, tall * 0.86), h.at.z);
      const away = this.point.distanceTo(eye);
      this.point.project(this.camera.camera);
      const { x, y, z } = this.point;
      list.push({
        id,
        x: ((x + 1) / 2) * this.size.w,
        y: ((1 - y) / 2) * this.size.h,
        away,
        ahead: z < 1,
      });
    }
    this.onTags(list);
  }

  /** Too few frames for a while: draw fewer pixels. The flight stays smooth. */
  private adapt(dt: number): void {
    this.slow = Math.max(-2, Math.min(3, this.slow + (dt > 1 / 26 ? dt : -dt * 0.7)));
    if (this.slow < 2.4 || this.sharpness <= 0.8) return;
    this.slow = 0;
    this.sharpness = Math.max(0.8, this.sharpness * 0.82);
    this.renderer.setPixelRatio(this.sharpness);
    this.renderer.setSize(this.size.w, this.size.h, false);
  }

  get info(): { triangles: number; calls: number; sharpness: number } {
    const { triangles, calls } = this.renderer.info.render;
    return { triangles, calls, sharpness: this.sharpness };
  }

  dispose(): void {
    this.gone = true;
    this.onTags = this.onPick = this.onBorn = this.onPlace = this.onTable = this.onSomebody = this.onHome = null;
    this.camera.dispose();
    for (const h of this.houses.values()) {
      for (const g of [h.body, h.around]) if (g) drop(g);
      h.rising?.paints.dispose();
    }
    this.climb?.paints.dispose();
    this.life?.dispose();
    this.green?.dispose();
    this.presents?.dispose();
    this.earth?.dispose();
    this.trees?.dispose();
    this.forest?.dispose();
    this.paints?.dispose();
    this.light.dispose();
    this.sky.dispose();
    this.marks.dispose();
    this.scene.traverse((x) => (x as Mesh).geometry?.dispose());
    this.renderer.dispose();
  }
}

function mergeExtras(to: Stuff["extras"], from: Stuff["extras"]): void {
  for (const key of Object.keys(from) as Array<keyof Stuff["extras"]>) (to[key] as unknown[]).push(...from[key]);
}
