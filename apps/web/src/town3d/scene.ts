import type { PlayerNation } from "@atlas/shared";
import { ACESFilmicToneMapping, Group, PCFShadowMap, Scene, WebGLRenderer } from "three";
import { seeThrough } from "../battle3d/sight";
import { createTrees, type Trees } from "../battle3d/trees";
import { TownCamera } from "./camera";
import { commonMakers, cottage } from "./common";
import { createEarth, type Earth } from "./ground";
import { createLand, type Land } from "./land";
import { nationMakers } from "./nations";
import { housePlaces, treesOf } from "./nature";
import { Paints, Stuff } from "./paints";
import { overview, plotOf, plots, styles } from "./plan";
import { createSky, type Hour, type Sky } from "./sky";
import { buildBridge, buildWalls } from "./walls";

export class TownScene {
  readonly camera: TownCamera;
  readonly land: Land;
  renderer: WebGLRenderer;
  scene = new Scene();
  sky!: Sky;
  earth!: Earth;
  trees!: Trees;
  paints!: Paints;
  clock = 0;
  constructor(private readonly o: { canvas: HTMLCanvasElement; nation: PlayerNation; hour: Hour; plain: boolean }) {
    this.land = createLand(o.nation === "volnytsia");
    this.renderer = new WebGLRenderer({ canvas: o.canvas, antialias: true });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.camera = new TownCamera(o.canvas, this.land.heightAt);
    for (const s of seeThrough.spots.value) s.w = 0;
  }
  async prepare(levels: Record<string, number> | null) {
    const { nation, hour, plain } = this.o;
    const style = styles[nation];
    this.sky = createSky(this.renderer, this.scene, hour, { reach: 118, shadowPixels: plain ? 2048 : 4096 });
    this.earth = await createEarth(this.land, plain);
    this.scene.add(this.earth.group);
    this.paints = await Paints.load(this.sky.look.lamps);
    const all: Record<string, number> = levels ?? { "town-hall": 3, storage: 3, market: 3, infirmary: 2, "grove-dwelling-1": 2, kurin: 3, "strilets-yard": 3, "steppe-stable": 3, "mavka-grove": 3, hrydnytsia: 3, "archer-gallery": 3, "prince-stable": 3, "falcon-tower": 3, "stalker-den": 3, "dog-yard": 3 };
    const own: Record<PlayerNation, string[]> = { volnytsia: ["kurin", "strilets-yard", "steppe-stable", "mavka-grove"], kniazivstvo: ["hrydnytsia", "archer-gallery", "prince-stable", "falcon-tower"], zona: ["stalker-den", "dog-yard"] };
    for (const id of ["town-hall", "storage", "market", "infirmary", nation === "volnytsia" ? "grove-dwelling-1" : "iron-workshop-1", ...own[nation]]) {
      const plot = plots[plotOf[id]!]!;
      const stuff = new Stuff();
      const make = commonMakers[id] ?? nationMakers[id]!;
      const level = all[id] ?? 1;
      if (level === 0) continue;
      make(stuff, level, style);
      const g = this.paints.build(stuff);
      g.position.set(plot.x, this.land.heightAt(plot.x, plot.z), plot.z);
      g.rotation.y = plot.yaw;
      this.scene.add(g);
    }
    const homes = housePlaces(this.land, 30);
    const town = new Stuff();
    homes.slice(0, [0, 8, 18, 30][all["town-hall"] ?? 1]).forEach((h, i) => cottage(town, style, h, i));
    buildWalls(town, this.land, all["town-hall"] ?? 1, style);
    buildBridge(town, this.land, style);
    this.scene.add(this.paints.build(town));
    this.trees = await createTrees(treesOf(this.land, nation, homes.map((h) => [h.x, h.z, h.size * 4.6] as const), plain ? 0.6 : 1));
    this.scene.add(this.trees.group);
    this.camera.look(overview.x, overview.z, overview, true, 0);
  }
  resize(w: number, h: number, d: number) {
    this.renderer.setPixelRatio(d);
    this.renderer.setSize(w, h, false);
    this.camera.resize(w, h);
  }
  frame(dt: number) {
    this.clock += dt;
    this.camera.update(dt);
    this.sky.follow(this.camera.camera.position, this.clock);
    this.earth.setTime(this.clock);
    this.trees.setTime(this.clock);
    this.renderer.render(this.scene, this.camera.camera);
  }
}
void Group;
