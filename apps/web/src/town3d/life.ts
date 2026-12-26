import {
  type BakedModel,
  buildModel,
  type ClipName,
  Crowd,
  lodFor,
  type Palette,
  paletteOf,
  pixelsTall,
} from "@atlas/models";
import { createRng, type ModelRecipe, modelRecipeSchema, type PlayerNation } from "@atlas/shared";
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  type IUniform,
  Matrix4,
  type Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Quaternion,
  type Raycaster,
  RGBADepthPacking,
  SRGBColorSpace,
  Vector3,
} from "three";
import folkJson from "../../../../content/town/folk.json";
import { recipes } from "../battle3d/data";
import { Puffs } from "../battle3d/puffs";
import { createTrees, type Trees } from "../battle3d/trees";
import type { TownCamera } from "./camera";
import { Flags } from "./flags";
import type { Hour } from "./hour";
import type { Lamp, LampLight } from "./lamps";
import { type Land, riverHalf, riverLine, roadLines } from "./land";
import { type Extras, type Paints, Stuff } from "./paints";
import { bridge } from "./plan";

/** Everybody who lives in the town and has no card. */
const townsfolk: ModelRecipe[] = (folkJson as unknown[]).map((r) => modelRecipeSchema.parse(r));

/** Who plays whom: the model and the outfit. */
const parts: Record<string, readonly [model: string, outfit: number]> = {
  trader: ["townsman", 1],
  man: ["townsman", 2],
  smith: ["townsman", 2],
  builder: ["townsman", 0],
  woman: ["townswoman", 0],
  healer: ["townswoman", 2],
};
const guards: Record<PlayerNation, string> = { volnytsia: "kozak", kniazivstvo: "druzhynnyk", zona: "stalker" };
const riders: Record<PlayerNation, string | null> = { volnytsia: "vershnyk", kniazivstvo: "vytiaz", zona: null };

const baked = new Map<string, BakedModel>();
/** Bodies are baked once for all towns; three outfits are enough for a crowd this small. */
function bodyOf(recipe: ModelRecipe): BakedModel {
  let body = baked.get(recipe.id);
  if (!body) {
    body = buildModel(recipe, { maxVariants: 3 });
    baked.set(recipe.id, body);
  }
  return body;
}

/** Clothes in the colours of the land. */
const wardrobe: Record<PlayerNation, ReadonlyArray<Partial<Record<"cloth" | "cloth2", string>>>> = {
  volnytsia: [
    { cloth: "#7a3b2e", cloth2: "#e2d6b8" },
    { cloth: "#4f5a3a", cloth2: "#dccfae" },
    { cloth: "#35506a", cloth2: "#e6ddc6" },
    { cloth: "#8a6a35", cloth2: "#cfc09a" },
  ],
  kniazivstvo: [
    { cloth: "#33476b", cloth2: "#dfe1de" },
    { cloth: "#5a4a3c", cloth2: "#cfc9bb" },
    { cloth: "#6a3a3a", cloth2: "#e0dccf" },
    { cloth: "#465449", cloth2: "#d8d2c0" },
  ],
  zona: [
    { cloth: "#5b5a43", cloth2: "#8d8870" },
    { cloth: "#6d5137", cloth2: "#9b937c" },
    { cloth: "#474d4c", cloth2: "#85877d" },
    { cloth: "#7a4a2c", cloth2: "#a0977c" },
  ],
};

export interface Person {
  who: string;
  model: string;
  outfit: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  clip: ClipName;
  time: number;
  palette: number;
  dye: number;
  scale: number;
  /** Pixels on the screen in the last frame; 0 while nobody can make them out. */
  tall?: number;
  /** Somebody has spoken to them: so many seconds they stand, turned to the eye, before they go back to `work`. */
  talk?: { left: number; yaw: number; work: ClipName };
}

/** The smallest figure a finger means before the house behind it, pixels. */
export const plainToSee = 17;
/** Those who are only a speck on the road answer too, where no house is meant. */
export const speck = 5;
/** Somebody who is spoken to stands so long, seconds: their words hang no longer. */
const talking = 6.4;

/** Who has been touched, and the figure to follow with the eye. */
export interface Somebody {
  who: string;
  at: Person;
}

interface Walker extends Person {
  line: readonly number[][];
  /** Metres along the line, and where to turn round. */
  at: number;
  from: number;
  to: number;
  way: 1 | -1;
  aside: number;
  speed: number;
  /** Seconds of standing and talking. */
  rest: number;
}

interface Place {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const turned = (p: Place, [x, y, z]: readonly [number, number, number]) => {
  const [c, s] = [Math.cos(p.yaw), Math.sin(p.yaw)];
  return { x: p.x + c * x + s * z, y: p.y + y, z: p.z - s * x + c * z };
};

/** A hanging branch: narrow leaves on both sides of a thin stem. */
function branchPicture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 256;
  const c = canvas.getContext("2d");
  if (c) {
    const rng = createRng(77);
    for (let stem = 0; stem < 3; stem++) {
      const x = 14 + stem * 18;
      const long = 256 * (0.72 + rng.next() * 0.28);
      for (let y = 3; y < long; y += 4.6) {
        for (const k of [-1, 1]) {
          const light = 105 + rng.next() * 110 + (y / 256) * 24;
          c.save();
          c.translate(x + Math.sin(y * 0.03 + stem) * 3, y);
          c.rotate(k * (0.55 + rng.next() * 0.5));
          c.fillStyle = `rgb(${light},${light},${light})`;
          c.beginPath();
          c.ellipse(k * 5.5, 5, 3, 9.5, -k * 0.5, 0, Math.PI * 2);
          c.fill();
          c.restore();
        }
      }
    }
  }
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** The hair of the great willow. */
class Strands {
  mesh: InstancedMesh | null = null;
  readonly group = new Group();
  private time: IUniform<number> = { value: 0 };
  private picture = branchPicture();
  private material = new MeshStandardMaterial({
    map: this.picture,
    alphaTest: 0.35,
    side: DoubleSide,
    roughness: 0.85,
  });
  private shade = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: this.picture, alphaTest: 0.35 });
  private geometry = new BufferGeometry();

  constructor() {
    // Two crossed ribbons, one metre long.
    const [ps, ns, uv, is]: [number[], number[], number[], number[]] = [[], [], [], []];
    const rows = 5;
    for (const [dx, dz] of [
      [1, 0],
      [0, 1],
    ] as const) {
      const base = ps.length / 3;
      for (let k = 0; k <= rows; k++) {
        const y = -k / rows;
        // Out from the crown first, then straight down.
        for (const side of [-1, 1]) {
          ps.push(dx * side * 0.5, y, dz * side * 0.5 + 0.42 * (1 - (1 + y) ** 2));
          ns.push(dz * 0.3, 0.55, dx * 0.3 + 0.4);
          uv.push((side + 1) / 2, 1 + y);
        }
        if (k < rows) {
          const i = base + k * 2;
          is.push(i, i + 1, i + 3, i, i + 3, i + 2);
        }
      }
    }
    this.geometry.setAttribute("position", new Float32BufferAttribute(ps, 3));
    this.geometry.setAttribute("normal", new Float32BufferAttribute(ns, 3));
    this.geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    this.geometry.setIndex(is);
    this.material.onBeforeCompile = (s) => {
      s.uniforms.uTime = this.time;
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;").replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
          float hang = -position.y;
          float seed = instanceMatrix[3][0] * 0.31 + instanceMatrix[3][2] * 0.23;
          transformed.x += (sin(uTime * 0.9 + seed) * 0.35 + sin(uTime * 2.1 + seed * 3.0) * 0.08) * hang * hang;
          transformed.z += cos(uTime * 0.7 + seed * 1.7) * 0.3 * hang * hang;`,
      );
      s.fragmentShader = s.fragmentShader.replace(
        "float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;",
        "float faceDirection = 1.0;",
      );
    };
  }

  set(list: ReadonlyArray<{ x: number; y: number; z: number; long: number; cx: number; cz: number }>): void {
    this.mesh?.dispose();
    this.mesh?.removeFromParent();
    this.mesh = null;
    if (list.length === 0) return;
    const rng = createRng(313);
    const each = 5;
    const mesh = new InstancedMesh(this.geometry, this.material, list.length * each);
    const [m, q, up] = [new Matrix4(), new Quaternion(), new Vector3(0, 1, 0)];
    const tint = new Color();
    const greens = ["#7f9450", "#6f8a4a", "#93984f", "#a89a4a", "#5f7c46"];
    list.forEach((s, i) => {
      const out = Math.atan2(s.x - s.cx, s.z - s.cz);
      for (let k = 0; k < each; k++) {
        const [a, r] = [rng.next() * Math.PI * 2, k === 0 ? 0 : 0.35 + rng.next() * 0.95];
        q.setFromAxisAngle(up, out + (rng.next() - 0.5) * 1.5);
        const long = s.long * (0.75 + rng.next() * 0.5);
        const wide = 0.8 + rng.next() * 0.6;
        m.compose(
          new Vector3(s.x + Math.sin(a) * r, s.y + 0.35 - r * 0.25, s.z + Math.cos(a) * r),
          q,
          new Vector3(wide, long, wide),
        );
        mesh.setMatrixAt(i * each + k, m);
        mesh.setColorAt(i * each + k, tint.set(greens[(i + k) % greens.length] as string).multiplyScalar(1.35));
      }
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = this.shade;
    mesh.frustumCulled = false;
    this.mesh = mesh;
    this.group.add(mesh);
  }

  update(seconds: number): void {
    this.time.value = seconds;
  }

  dispose(): void {
    this.mesh?.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.shade.dispose();
    this.picture.dispose();
  }
}

/** A wheel with teeth or the sails of a mill, made once of the materials of the town. */
function wheelStuff(kind: Extras["wheels"][number]["kind"]): Stuff {
  const s = new Stuff();
  if (kind === "sails") {
    s.logs.dye("#6b543f").rod([0, 0, -0.5], [0, 0, 0.5], 0.09, 0.09, 8);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const at = (r: number, side: number, z = 0): [number, number, number] => [
        Math.sin(a) * r + Math.cos(a) * side,
        Math.cos(a) * r - Math.sin(a) * side,
        z,
      ];
      s.logs.dye("#7a6048").rod(at(0, 0), at(1, 0), 0.026, 0.016, 5);
      for (let k = 0; k < 6; k++) s.logs.rod(at(0.26 + k * 0.145, -0.02), at(0.26 + k * 0.145, 0.24), 0.008, 0.008, 3);
      s.logs.rod(at(0.24, 0.24), at(1, 0.24), 0.01, 0.01, 3);
      const [p, q, r, t] = [at(0.25, 0.01, 0.015), at(0.25, 0.235, 0.05), at(0.99, 0.235, 0.05), at(0.99, 0.01, 0.015)];
      s.cloth.dye("#d9ceb2").face([p, q, r, t]);
    }
    return s;
  }
  const [teeth, wood] = kind === "gear" ? [16, "#6b543f"] : [12, "#7a6048"];
  const n = 24;
  for (let i = 0; i < n; i++) {
    const [a, b] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
    s.logs
      .dye(wood)
      .rod([Math.sin(a) * 0.86, Math.cos(a) * 0.86, 0], [Math.sin(b) * 0.86, Math.cos(b) * 0.86, 0], 0.07, 0.07, 5);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    s.logs.rod([0, 0, 0], [Math.sin(a) * 0.86, Math.cos(a) * 0.86, 0], 0.04, 0.035, 5);
  }
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    s.metal
      .dye("#7d7363")
      .rod([Math.sin(a) * 0.88, Math.cos(a) * 0.88, 0], [Math.sin(a) * 1.02, Math.cos(a) * 1.02, 0], 0.045, 0.035, 5);
  }
  s.metal.rod([0, 0, -0.14], [0, 0, 0.14], 0.12, 0.12, 8);
  return s;
}

export interface LifeOptions {
  land: Land;
  nation: PlayerNation;
  hour: Hour;
  paints: Paints;
  light: LampLight;
  plain: boolean;
}

/**
 * Everything in the town that moves: smoke over the roofs, fires, flags, sails, branches of the willow, people
 * on the roads, birds over the towers. A building says where its things are; when it grows, they are set anew.
 */
export class Life {
  readonly group = new Group();
  readonly puffs: Puffs;
  private flags = new Flags();
  private strands = new Strands();
  private homes = new Map<string, { extras: Extras; place: Place }>();
  private smokes: Array<{ x: number; y: number; z: number; big: number; dark: boolean; next: number }> = [];
  private fires: Array<{ x: number; y: number; z: number; big: number; next: number }> = [];
  private wheels: Array<{ mesh: Group; speed: number }> = [];
  private oaks: Trees | null = null;
  private planted = 0;
  private people: Person[] = [];
  private walkers: Walker[] = [];
  private birds: Array<{ a: number; far: number; high: number; speed: number; x: number; z: number; time: number }> =
    [];
  private crowds = new Map<string, Crowd>();
  private wanted = new Set<string>();
  private baking = false;
  private gone = false;
  private mist = 0;
  private readonly rng = createRng(5309);
  private hour: Hour;
  /** Something big has got its leaves: shadows have to be drawn anew. */
  onPlanted: (() => void) | null = null;

  constructor(private readonly o: LifeOptions) {
    this.hour = o.hour;
    this.puffs = new Puffs(o.plain ? 160 : 340);
    this.setHour(o.hour);
    this.group.add(this.flags.mesh, this.strands.group, this.puffs.mesh, o.light.glows);
    for (let i = 0; i < 9; i++) {
      const near = i < 6;
      this.birds.push({
        a: this.rng.next() * 6.28,
        far: near ? 16 + this.rng.next() * 16 : 55 + this.rng.next() * 25,
        high: near ? 50 + this.rng.next() * 9 : 38 + this.rng.next() * 14,
        speed: (near ? 7 : 9) + this.rng.next() * 2,
        x: near ? 0 : -20,
        z: near ? -26 : 10,
        time: this.rng.next() * 3,
      });
    }
  }

  setHour(hour: Hour): void {
    this.hour = hour;
    this.puffs.tint({ morning: "#ded3c2", day: "#ffffff", evening: "#a98873", night: "#33415a" }[hour]);
  }

  private nationRecipe(who: string): ModelRecipe | undefined {
    return townsfolk.find((r) => r.id === who) ?? recipes[who];
  }

  /** What a building brings with it; `null` when it is gone. */
  set(id: string, extras: Extras | null, place: Place = { x: 0, y: 0, z: 0, yaw: 0 }): void {
    if (extras) this.homes.set(id, { extras, place });
    else this.homes.delete(id);
  }

  /** Puts all things of all buildings in their places. */
  settle(): void {
    const lamps: Lamp[] = [];
    const flags: Parameters<Flags["set"]>[0][number][] = [];
    const strands: Parameters<Strands["set"]>[0][number][] = [];
    const oaks: Parameters<typeof createTrees>[0][number][] = [];
    this.smokes = [];
    this.fires = [];
    this.people = [];
    for (const w of this.wheels) {
      for (const m of w.mesh.children as Mesh[]) m.geometry.dispose();
      w.mesh.removeFromParent();
    }
    this.wheels = [];
    for (const { extras, place } of this.homes.values()) {
      for (const s of extras.smokes) {
        this.smokes.push({ ...turned(place, s.at), big: s.big, dark: s.dark ?? false, next: this.rng.next() });
      }
      for (const s of extras.fires)
        this.fires.push({ ...turned(place, s.at), big: s.big, next: this.rng.next() * 0.1 });
      for (const s of extras.lamps) lamps.push({ ...turned(place, s.at), big: s.big });
      for (const f of extras.flags) flags.push({ ...turned(place, f.at), big: f.big, color: f.color, edge: f.edge });
      for (const s of extras.strands) {
        strands.push({ ...turned(place, s.at), long: s.long, cx: place.x, cz: place.z });
      }
      for (const t of extras.trees) {
        const { x, y, z } = turned(place, t.at);
        oaks.push({ kind: "oak", x, y, z, scale: t.big });
      }
      for (const w of extras.wheels) {
        const mesh = this.o.paints.build(wheelStuff(w.kind));
        const at = turned(place, w.at);
        mesh.position.set(at.x, at.y, at.z);
        mesh.rotation.order = "YXZ";
        mesh.rotation.y = place.yaw + w.yaw;
        mesh.scale.setScalar(w.big);
        for (const m of mesh.children) m.castShadow = false;
        this.group.add(mesh);
        this.wheels.push({ mesh, speed: w.speed });
      }
      for (const f of extras.folk) {
        const at = turned(place, f.at);
        this.people.push(this.person(f.who, at.x, at.y, at.z, place.yaw + f.yaw, f.clip));
      }
    }
    this.o.light.set(lamps);
    this.flags.set(flags);
    this.strands.set(strands);
    const turn = ++this.planted;
    void createTrees(oaks).then((trees) => {
      if (this.gone || turn !== this.planted) {
        trees.dispose();
        return;
      }
      this.oaks?.dispose();
      this.oaks = trees;
      this.group.add(trees.group);
      this.onPlanted?.();
    });
  }

  private person(who: string, x: number, y: number, z: number, yaw: number, clip: ClipName): Person {
    const real = who === "guard" ? guards[this.o.nation] : who;
    const [model, outfit] = parts[real] ?? [real, Math.floor(this.rng.next() * 3)];
    this.wanted.add(model);
    return {
      who,
      model,
      outfit,
      x,
      y,
      z,
      yaw,
      clip,
      time: this.rng.next() * 5,
      // Only townspeople have a wardrobe; a fighter wears his own.
      palette: townsfolk.some((r) => r.id === model) ? Math.floor(this.rng.next() * 4) : 0,
      dye: this.rng.next(),
      scale: 1.12,
    };
  }

  /** People on the roads: the bigger the town, the more of them. */
  crowd(count: number): void {
    const { nation } = this.o;
    while (this.walkers.length > count) this.walkers.pop();
    while (this.walkers.length < count) {
      const n = this.walkers.length;
      const { road, line } = roadLines[n % roadLines.length] as (typeof roadLines)[number];
      const lengths = lengthsOf(line);
      const all = lengths[lengths.length - 1] as number;
      const rider = n % 9 === 4 ? riders[nation] : null;
      const guard = !rider && n % 6 === 5;
      const who = rider ?? (guard ? "guard" : n % 2 ? "woman" : "man");
      const p = this.person(who, 0, 0, 0, 0, "walk");
      if (!rider && !guard) p.outfit = Math.floor(this.rng.next() * 3);
      // On the main road nobody goes farther than the far end of the bridge.
      const from = road === roadLines[0]?.road ? (rider ? 30 : 58) : 2;
      this.walkers.push({
        ...p,
        line,
        at: from + this.rng.next() * (all - from - 2),
        from,
        to: all - 2,
        way: this.rng.next() < 0.5 ? 1 : -1,
        aside: (0.5 + this.rng.next() * (road.wide / 2 - 0.9)) * 1,
        speed: rider ? 2.9 : 1.15 + this.rng.next() * 0.35,
        rest: 0,
      });
    }
  }

  /** Bodies are baked one at a time between frames, so the town is on the screen before its people. */
  private async bake(): Promise<void> {
    if (this.baking) return;
    this.baking = true;
    for (const id of this.wanted) {
      if (this.crowds.has(id)) continue;
      const recipe = this.nationRecipe(id);
      await new Promise((r) => setTimeout(r, 30));
      if (this.gone) return;
      if (!recipe) {
        this.wanted.delete(id);
        continue;
      }
      const crowd = new Crowd(bodyOf(recipe), 12);
      crowd.castShadow = false;
      if (townsfolk.includes(recipe)) {
        crowd.setPalettes(
          wardrobe[this.o.nation].map((w) => {
            const own: Palette = { ...paletteOf(recipe) };
            return Object.assign(own, w);
          }),
        );
      }
      this.crowds.set(id, crowd);
      this.group.add(crowd.group);
    }
    this.baking = false;
  }

  update(dt: number, seconds: number, camera: Pick<TownCamera, "camera">, screenHeight: number): void {
    const { land, plain } = this.o;
    const { hour } = this;
    this.flags.update(seconds);
    this.strands.update(seconds);
    this.oaks?.setTime(seconds);
    this.o.light.update(seconds);
    for (const w of this.wheels) w.mesh.rotation.z -= w.speed * dt;

    for (const s of this.smokes) {
      s.next -= dt;
      if (s.next > 0) continue;
      s.next = (plain ? 1.3 : 0.75) * (0.7 + this.rng.next() * 0.6);
      this.puffs.add(s.dark ? "smoke" : "hearth", s.x, s.y, s.z, [0.7, 0.9, -0.25], s.big * 0.8);
    }
    for (const f of this.fires) {
      f.next -= dt;
      if (f.next > 0) continue;
      f.next = 0.09 + this.rng.next() * 0.05;
      const j = () => (this.rng.next() - 0.5) * 0.4 * f.big;
      this.puffs.add("fire", f.x + j(), f.y, f.z + j(), [j(), 0.4, j()], f.big * 0.42);
      if (this.rng.next() < 0.06) this.puffs.add("spark", f.x, f.y + 0.3, f.z, [j() * 3, 2.6, j() * 3], 0.6);
    }
    // Mist over the river after the rain.
    if (!plain && hour !== "day") {
      this.mist -= dt;
      if (this.mist <= 0) {
        this.mist = 0.55;
        const p = riverLine[8 + Math.floor(this.rng.next() * (riverLine.length - 40))] as number[];
        const off = () => (this.rng.next() - 0.5) * riverHalf * 1.6;
        this.puffs.add("fog", (p[0] as number) + off(), 1.6, (p[1] as number) + off(), [0.8, 0, 0.3], 1.1);
      }
    }
    this.puffs.update(dt);

    if ([...this.wanted].some((id) => !this.crowds.has(id))) void this.bake();
    for (const c of this.crowds.values()) c.begin();
    const eye = camera.camera.position;
    const show = (p: Person) => {
      const crowd = this.crowds.get(p.model);
      if (!crowd) return;
      const far = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
      const tall = pixelsTall(crowd.model.height, far, camera.camera, screenHeight);
      p.tall = tall;
      if (tall < 2.5) return;
      const lod = lodFor(tall);
      crowd.add(p.outfit, plain && lod === 0 ? 1 : lod, p);
    };
    for (const p of this.people) {
      p.time += dt;
      this.listen(p, dt);
      const clip = this.crowds.get(p.model)?.model.clips[p.clip];
      // Blows and shots are played once and again after a breath.
      if (clip && !clip.loop && p.time > clip.seconds + 0.5) p.time = 0;
      show(p);
    }
    for (const w of this.walkers) {
      this.walk(w, dt, land);
      show(w);
    }
    this.fly(dt, show);
    for (const c of this.crowds.values()) c.end();
  }

  /**
   * Whoever is under a finger: people on the roads, at work and at their drill, not the birds. They stop and look at
   * the one who has called them; whoever flies answers to nobody. Nobody smaller than `least` pixels is meant;
   * `hidden` tells whether something stands before that place.
   */
  touch(ray: Raycaster, thick: number, least: number, hidden: (far: number) => boolean): Somebody | null {
    let best: { p: Person; off: number; far: number } | null = null;
    const { origin } = ray.ray;
    for (const p of [...this.people, ...this.walkers]) {
      if ((p.tall ?? 0) < least) continue;
      const head = this.tallOf(p) * 0.95;
      const off = Math.sqrt(
        ray.ray.distanceSqToSegment(new Vector3(p.x, p.y + 0.2, p.z), new Vector3(p.x, p.y + head, p.z)),
      );
      const far = Math.hypot(p.x - origin.x, p.y + 1 - origin.y, p.z - origin.z);
      if (off < Math.max(0.5, far * thick * 0.8) && off < (best?.off ?? Number.POSITIVE_INFINITY))
        best = { p, off, far };
    }
    // A counter or a fence before somebody does not hide them, a house does.
    if (!best || hidden(best.far - 2.5)) return null;
    const { p } = best;
    const yaw = Math.atan2(origin.x - p.x, origin.z - p.z);
    p.talk = { left: talking, yaw, work: p.talk?.work ?? p.clip };
    p.clip = "idle";
    p.time = 0;
    return { who: p.who, at: p };
  }

  /** Metres from the ground to the top of the head: a dog is not as tall as its master, a rider is taller. */
  tallOf(p: Person): number {
    return (this.crowds.get(p.model)?.model.height ?? 1.76) * p.scale;
  }

  /** Where the words of somebody belong: over the head, wherever they are now. */
  headOf(at: Person, into: Vector3): Vector3 {
    return into.set(at.x, at.y + this.tallOf(at) + 0.6, at.z);
  }

  /**
   * Whether somebody else stands between an eye and that place, or anywhere in the near half of what it sees.
   * Neighbours at the side belong to the picture.
   */
  between(eye: Vector3, place: Vector3, but: Person | null): boolean {
    const [dx, dz] = [place.x - eye.x, place.z - eye.z];
    const long = Math.hypot(dx, dz) || 1;
    return [...this.people, ...this.walkers].some((p) => {
      if (p === but) return false;
      const along = ((p.x - eye.x) * dx + (p.z - eye.z) * dz) / long;
      const aside = Math.abs((p.x - eye.x) * dz - (p.z - eye.z) * dx) / long;
      const wide = Math.max(0.5, this.tallOf(p) * 0.45);
      return along > -1 && along < long - 0.3 && aside < wide + (along < long / 2 ? Math.max(0, along) * 0.36 : 0);
    });
  }

  /** Trees of the yards and branches of the willow: they hide whoever stands behind them. */
  get leaves(): Group[] {
    return this.oaks ? [this.oaks.group, this.strands.group] : [this.strands.group];
  }

  /** Somebody stands still for a picture and looks that way. The answer lets them go back to what they were at. */
  pose(at: Person, yaw: number): () => void {
    const { yaw: was, clip, time } = at;
    Object.assign(at, { yaw, clip: "idle", time: 0.4 } satisfies Partial<Person>);
    return () => Object.assign(at, { yaw: was, clip, time } satisfies Partial<Person>);
  }

  /** Somebody who is spoken to turns round and waits; afterwards the work goes on. */
  private listen(p: Person, dt: number): boolean {
    if (!p.talk) return false;
    p.talk.left -= dt;
    if (p.talk.left <= 0) {
      p.clip = p.talk.work;
      p.time = 0;
      p.talk = undefined;
      return false;
    }
    const turn = ((p.talk.yaw - p.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    p.yaw += turn * Math.min(1, dt * 6);
    return true;
  }

  private walk(w: Walker, dt: number, land: Land): void {
    w.time += dt;
    if (this.listen(w, dt)) return;
    if (w.rest > 0) {
      w.rest -= dt;
      if (w.rest <= 0) {
        w.clip = "walk";
        w.time = 0;
      }
    } else {
      w.at += w.way * w.speed * dt;
      if (w.at > w.to || w.at < w.from) {
        w.way = w.at > w.to ? -1 : 1;
        w.at = Math.min(w.to, Math.max(w.from, w.at));
      }
      if (this.rng.next() < dt * 0.012 && w.speed < 2) {
        w.rest = 3 + this.rng.next() * 6;
        w.clip = "idle";
      }
    }
    const lengths = lengthsOf(w.line);
    let i = 1;
    while (i < lengths.length - 1 && (lengths[i] as number) < w.at) i++;
    const [a, b] = [w.line[i - 1] as number[], w.line[i] as number[]];
    const [ax, az, ay, bx, bz, by] = [a[0], a[1], a[2], b[0], b[1], b[2]] as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const long = (lengths[i] as number) - (lengths[i - 1] as number) || 1;
    const t = (w.at - (lengths[i - 1] as number)) / long;
    const [dx, dz] = [(bx - ax) / long, (bz - az) / long];
    // Everyone keeps to the right.
    const side = w.aside * w.way;
    w.x = ax + (bx - ax) * t - dz * side;
    w.z = az + (bz - az) * t + dx * side;
    const onBridge = w.line === roadLines[0]?.line && w.z > bridge.from[1] && w.z < bridge.to[1];
    w.y = onBridge ? ay + (by - ay) * t : land.heightAt(w.x, w.z);
    const goal = Math.atan2(dx * w.way, dz * w.way);
    const turn = ((goal - w.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    w.yaw += turn * Math.min(1, dt * 5);
    const clip = this.crowds.get(w.model)?.model.clips.walk;
    // The feet do not slide: the clip runs as fast as the walker.
    if (clip && w.clip === "walk" && clip.distance > 0) w.time += dt * (w.speed / (clip.distance / clip.seconds) - 1);
  }

  private fly(dt: number, show: (p: Person) => void): void {
    const model = this.hour === "night" ? "netopyry" : "kruky";
    this.wanted.add(model);
    for (const b of this.birds) {
      b.a += (b.speed / b.far) * dt;
      b.time += dt;
      show({
        who: model,
        model,
        outfit: 0,
        x: b.x + Math.sin(b.a) * b.far,
        y: b.high + Math.sin(b.time * 0.5) * 2.4,
        z: b.z + Math.cos(b.a) * b.far,
        yaw: b.a + Math.PI / 2,
        clip: "run",
        time: b.time,
        palette: 0,
        dye: 0.4,
        scale: 1.5,
      });
    }
  }

  /** Dust and splinters where something has grown. */
  thud(x: number, y: number, z: number, reach: number): void {
    const n = this.o.plain ? 10 : 22;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.rng.next() * 0.3;
      const [px, pz] = [Math.sin(a), Math.cos(a)];
      this.puffs.add("dust", x + px * reach * 0.8, y + 0.4, z + pz * reach * 0.8, [px * 2.4, 0.7, pz * 2.4], 1.5);
    }
  }

  dispose(): void {
    this.gone = true;
    this.flags.dispose();
    this.strands.dispose();
    this.oaks?.dispose();
    this.puffs.dispose();
    for (const w of this.wheels) for (const m of w.mesh.children as Mesh[]) m.geometry.dispose();
    // The bodies stay for the next visit; only this town's copies on the graphics card go.
    for (const c of this.crowds.values()) c.dispose();
    this.group.removeFromParent();
  }
}

const measured = new WeakMap<readonly number[][], number[]>();
/** Metres from the start of a line to each of its points. */
function lengthsOf(line: readonly number[][]): number[] {
  let out = measured.get(line);
  if (!out) {
    out = [0];
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1] as number[], line[i] as number[]];
      out.push(
        (out[i - 1] as number) + Math.hypot((b[0] as number) - (a[0] as number), (b[1] as number) - (a[1] as number)),
      );
    }
    measured.set(line, out);
  }
  return out;
}
