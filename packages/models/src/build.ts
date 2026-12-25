import { type HumanPlace, humanParts, humanPlaces, type ModelRecipe } from "@atlas/shared";
import type { BufferGeometry } from "three";
import {
  type BeastFrame,
  type BirdFrame,
  beastFrame,
  beastRig,
  birdFrame,
  birdRig,
  buildBeast,
  buildBird,
} from "./beast";
import { buildMainWeapon, buildOffHand } from "./gear";
import { buildHuman, grip, type HumanFrame, type HumanOutfit, humanFrame, humanRig } from "./human";
import { type AtlasLayout, type Island, type Lod, lods, MeshBuilder, packIslands, place, type Skin } from "./mesh";
import { BeastMotion, BirdMotion, HumanMotion, stanceOf, wingPose } from "./motion";
import { type Clip, Pose, Rig } from "./rig";
import { buildTwigs } from "./tree";
import { buildWings, type Plumage, type WingFrame, wingRig } from "./wings";

/** Every model has these clips; a clip a body has no use for repeats a close one. */
export const clipNames = ["idle", "walk", "run", "attack", "attack2", "shoot", "cheer", "die", "die2"] as const;
export type ClipName = (typeof clipNames)[number];

export interface ClipInfo {
  name: ClipName;
  /** First row in the matrices. */
  start: number;
  frames: number;
  seconds: number;
  loop: boolean;
  /** Metres covered in one loop on the ground; 0 for clips that stand still. */
  distance: number;
}

export interface ModelVariant {
  outfit: HumanOutfit | null;
  /** One geometry per level of detail, closest first. */
  lods: BufferGeometry[];
}

/** A finished fighter: meshes plus animations baked into matrices, so a graphics card can play a crowd. */
export interface BakedModel {
  recipe: ModelRecipe;
  rig: Rig;
  clips: Record<ClipName, ClipInfo>;
  /** rows × joints × 12 numbers: the 3×4 skinning matrix of every joint in every frame. */
  matrices: Float32Array<ArrayBuffer>;
  rows: number;
  variants: ModelVariant[];
  layout: AtlasLayout;
  /** Metres from the ground to the top, and the room one fighter needs around them. */
  height: number;
  radius: number;
  flying: boolean;
}

export const emptyOutfit: HumanOutfit = Object.fromEntries(
  humanPlaces.map((place) => [place, humanParts[place][0]]),
) as unknown as HumanOutfit;

/**
 * The outfits of a squad. A place with a list of parts makes fighters differ: the first variant takes the
 * first choices, the next ones walk through the lists at different speeds.
 */
export function outfitsOf(recipe: ModelRecipe): HumanOutfit[] {
  const parts = recipe.human?.parts;
  if (!parts) return [];
  const lists = humanPlaces.map((place) => {
    const choice = parts[place];
    return {
      place,
      options: choice === undefined ? [humanParts[place][0]] : Array.isArray(choice) ? choice : [choice],
    };
  });
  const varied = Math.max(...lists.map((l) => l.options.length));
  const count = varied === 1 ? 1 : Math.min(4, Math.max(3, varied));
  return Array.from({ length: count }, (_, i) => {
    const outfit = Object.fromEntries(
      lists.map(({ place, options }, k) => [place, options[(i + (i > 0 ? k * (i - 1) : 0)) % options.length]]),
    ) as unknown as HumanOutfit;
    // Nobody fights undressed.
    if (recipe.human?.build.sex === "female" && outfit.torso === "bare" && recipe.human.build.surface === "skin") {
      outfit.torso = "rags";
    }
    return outfit;
  });
}

interface Body {
  rig: Rig;
  human: HumanFrame | null;
  beast: BeastFrame | null;
  bird: BirdFrame | null;
  humanWings: WingFrame | null;
  flying: boolean;
}

function assemble(recipe: ModelRecipe, outfit: HumanOutfit | null): Body {
  const rig = new Rig();
  const beast = recipe.beast ? beastFrame(recipe.beast) : null;
  const bird = recipe.bird ? birdFrame(recipe.bird) : null;
  let human: HumanFrame | null = null;
  let humanWings: WingFrame | null = null;
  if (beast) beastRig(rig, beast);
  if (bird) birdRig(rig, bird);
  if (recipe.human) {
    const plain = humanFrame(recipe.human.build);
    if (beast) {
      const [x, y, z] = beast.saddle;
      human = humanFrame(recipe.human.build, [x, y + 0.075 * plain.s - plain.hipY, z], "r.");
      humanRig(rig, human, "root");
    } else if (recipe.broom) {
      human = plain;
      rig.add("root", null, [0, plain.hipY, 0]);
      humanRig(rig, human, "root");
    } else {
      human = plain;
      humanRig(rig, human, null);
    }
    if (outfit?.back === "bat-wings" || outfit?.back === "feather-wings") {
      const { s } = human;
      humanWings = {
        prefix: "w.",
        parent: `${human.prefix}chest`,
        root: [human.origin[0] + 0.05 * s, human.origin[1] + human.chestY + 0.17 * s, human.origin[2] - 0.13 * s],
        length: 1.55 * s,
        chord: 0.98 * s,
      };
      wingRig(rig, humanWings);
    }
  }
  const flying =
    bird !== null || recipe.broom || (beast ? beast.wings !== null : humanWings !== null && recipe.kind === "flyer");
  return { rig, human, beast, bird, humanWings, flying };
}

function buildMesh(recipe: ModelRecipe, body: Body, outfit: HumanOutfit | null, lod: Lod): MeshBuilder {
  const b = new MeshBuilder(lod);
  const { rig, human, beast, bird, humanWings } = body;
  if (beast) buildBeast(b, rig, beast);
  if (bird) buildBird(b, rig, bird);
  if (human && outfit) {
    const seated = beast !== null || recipe.broom;
    buildHuman(b, rig, human, outfit, seated);
    const hands = (side: "R" | "L"): Skin => [rig.index(`${human.prefix}hand${side}`)];
    b.at(place(human.origin), () => {
      // Bows belong to the left hand: the right one draws.
      b.at(grip(human, outfit.main === "bow" ? "L" : "R"), () =>
        buildMainWeapon(b, outfit.main, hands(outfit.main === "bow" ? "L" : "R")),
      );
      b.at(grip(human, "L"), () => buildOffHand(b, outfit.off, hands("L"), 1));
      if (outfit.main === "claws" && human.build.surface === "bark") {
        const size = (human.build.hands * human.limb) / human.s;
        for (const [side, out] of [
          ["R", -1],
          ["L", 1],
        ] as const) {
          b.at(grip(human, side), () => b.part("twigs", () => buildTwigs(b, human, hands(side), size, out)));
        }
      }
    });
    if (humanWings) {
      const owl: Plumage = { flight: "hide", covers: "hide", tile: "owl" };
      buildWings(b, rig, humanWings, outfit.back === "bat-wings" ? null : owl);
    }
    if (recipe.broom) buildBroom(b, human, [rig.index("root")]);
  }
  return b;
}

function buildBroom(b: MeshBuilder, f: HumanFrame, skin: Skin): void {
  const { s, hipY } = f;
  const y = hipY - 0.115 * s;
  b.part("broom", () => {
    b.tube(
      [
        { p: [0, y + 0.1 * s, 1.05 * s], r: 0.02 * s },
        { p: [0, y + 0.02 * s, 0.4 * s], r: 0.024 * s },
        { p: [0, y, -0.5 * s], r: 0.026 * s },
      ],
      skin,
      { slot: "wood", tile: "bark", density: 4 / s, seg: 7, capStart: true, up: [0, 1, 0] },
    );
    b.tube(
      [
        { p: [0, y, -0.45 * s], r: 0.03 * s },
        { p: [0, y, -0.56 * s], r: 0.06 * s },
        { p: [0, y - 0.01 * s, -0.8 * s], r: [0.13 * s, 0.1 * s] },
        { p: [0, y - 0.02 * s, -1.12 * s], r: [0.17 * s, 0.11 * s] },
        { p: [0, y - 0.03 * s, -1.22 * s], r: [0.13 * s, 0.07 * s] },
      ],
      skin,
      { slot: "bone", tile: "hair", density: 4 / s, seg: 9, capEnd: true, up: [0, 1, 0] },
    );
    b.tube(
      [
        { p: [0, y, -0.6 * s], r: 0.077 * s },
        { p: [0, y, -0.65 * s], r: 0.085 * s },
      ],
      skin,
      { slot: "trim", tile: "weave", density: 8 / s, seg: 9, up: [0, 1, 0] },
    );
  });
}

function clipsOf(body: Body, outfit: HumanOutfit | null): Array<Clip & { name: ClipName }> {
  const { human, beast, bird, humanWings, flying } = body;
  const rider = beast !== null;
  const broom = human !== null && !beast && body.rig.has("root");
  const hm =
    human && outfit
      ? new HumanMotion(
          human,
          outfit,
          rider
            ? { width: 0.3 * (beast?.s ?? 1) * Math.sqrt(beast?.build.bulk ?? 1), drop: 0.92 }
            : broom
              ? { width: 0.1 * human.s, drop: 0.95 }
              : null,
        )
      : null;
  const bm = beast ? new BeastMotion(beast) : null;
  const birdm = bird ? new BirdMotion(bird) : null;
  const size = Math.sqrt(Math.max(beast ? beast.height / 1.5 : 1, (human?.s ?? 1) * (rider ? 0 : 1), bird ? 0.5 : 0));
  const ranged = outfit ? ["bow", "gun", "staff"].includes(stanceOf(outfit.main)) : false;

  /** Flying people: the body leans into the flight, legs trail behind. */
  const float = (t: number, pose: Pose, forward: number, act: (pose: Pose) => void) => {
    if (!human) return;
    const { s, prefix } = human;
    const bob = Math.sin(t * Math.PI * 2);
    if (broom) {
      pose.shift("root", 0, 0.05 * s * bob, 0);
      pose.turn("root", -0.06 + 0.1 * forward + 0.03 * bob, 0, 0.04 * bob);
      act(pose);
      pose.turn(`${prefix}cloak`, 0.25 + 0.5 * forward, 0, 0);
      return;
    }
    act(pose);
    pose.shift(`${prefix}hips`, 0, 0.08 * s * -Math.sin((t - 0.18) * Math.PI * 2), 0);
    pose.turn(`${prefix}hips`, 0.15 + 0.75 * forward, 0, 0);
    pose.turn(`${prefix}head`, -0.1 - 0.5 * forward, 0, 0);
    for (const [side, k] of [
      ["R", 1],
      ["L", 0.4],
    ] as const) {
      const leg = pose.rot[body.rig.index(`${prefix}leg${side}`)];
      const knee = pose.rot[body.rig.index(`${prefix}knee${side}`)];
      leg?.identity();
      knee?.identity();
      pose.rot[body.rig.index(`${prefix}foot${side}`)]?.identity();
      pose.turn(`${prefix}leg${side}`, 0.12 - 0.35 * k * (1 - forward) + 0.05 * bob, 0, 0);
      pose.turn(`${prefix}knee${side}`, 0.35 + 0.35 * k, 0, 0);
      pose.turn(`${prefix}foot${side}`, 0.6, 0, 0);
    }
    if (humanWings) wingPose(pose, 1, 0.15 + 0.6 * bob, 0.4 * Math.sin((t - 0.2) * Math.PI * 2), "w.");
  };
  const airborne = flying && !beast && !bird;
  const folded = (pose: Pose) => {
    if (humanWings && !airborne) wingPose(pose, 0, 0, 0, "w.");
  };

  const make = (
    name: ClipName,
    seconds: number,
    frames: number,
    loop: boolean,
    distance: number,
    sample: (t: number, pose: Pose) => void,
  ) => ({ name, seconds, frames, loop, distance, sample });
  const gait = (run: number) => (t: number, pose: Pose) => {
    if (birdm) birdm.fly(t, pose, run);
    if (bm) run > 0.5 ? bm.run(t, pose, flying) : bm.walk(t, pose, flying);
    if (!hm) return;
    if (airborne) float(t, pose, 0.35 + 0.65 * run, (p) => (broom ? hm.gait(t, p, run) : hm.idle(t, p)));
    else hm.gait(t, pose, run);
    folded(pose);
  };
  const strike = (second: boolean) => (t: number, pose: Pose) => {
    if (birdm) birdm.attack(t, pose);
    if (bm) bm.attack(t, pose, flying, hm !== null, second);
    if (!hm) return;
    if (airborne) float(t * 2, pose, 0.1, (p) => hm.attack(t, p, second));
    else hm.attack(t, pose, second);
    folded(pose);
  };
  const fall = (forward: boolean) => (t: number, pose: Pose) => {
    if (birdm) birdm.die(t, pose);
    if (bm) bm.die(t, pose);
    if (!hm) return;
    if (beast) {
      // The rider goes down with the mount and is thrown clear of it.
      const { s } = hm.f;
      const k = Math.min(1, Math.max(0, (t - 0.12) / 0.55)) ** 1.4;
      hm.idle(0, pose);
      const p = hm.f.prefix;
      pose.shift(`${p}hips`, 0.5 * s * k, 0.28 * s * Math.sin(k * Math.PI) - 0.1 * s * k, 0);
      pose.turn(`${p}hips`, -0.3 * k, 0.5 * k, -0.5 * k);
      for (const [side, x] of [
        ["R", -1],
        ["L", 1],
      ] as const) {
        pose.turn(`${p}arm${side}`, -0.8 * k, 0, x * 0.9 * k);
      }
      return;
    }
    if (broom) {
      const { s, hipY } = hm.f;
      const k = Math.min(1, t / 0.7) ** 1.6;
      pose.shift("root", 0, (0.2 * s - hipY) * k, 0);
      pose.turn("root", 0.35 * Math.sin(k * Math.PI), 0, 1.45 * k);
      hm.idle(0, pose);
      return;
    }
    hm.die(t, pose, forward);
    if (humanWings) wingPose(pose, 0.7, 0.1, 0, "w.");
  };
  const walkLength = beast ? (bm?.distance(0) ?? 1) : hm ? hm.distance(0) : 1;
  const runLength = beast ? (bm?.distance(1) ?? 2) : hm ? hm.distance(1) : 2;
  const air = flying ? 0 : 1;
  const beat = bird ? 0.42 : flying ? 0.95 * size : 1;
  return [
    make("idle", flying ? beat : 2.6 * size, flying ? 20 : 24, true, 0, (t, pose) => {
      if (birdm) birdm.fly(t, pose, 0);
      if (bm) bm.idle(t, pose, flying);
      if (!hm) return;
      if (airborne) float(t, pose, 0, (p) => hm.idle(t, p));
      else hm.idle(t, pose);
      folded(pose);
    }),
    make("walk", flying ? beat : 1.05 * size, 20, true, walkLength * air, gait(0)),
    make("run", flying ? beat * 0.85 : 0.62 * size, 18, true, runLength * air, gait(1)),
    make("attack", bird ? 0.9 : 1.05 * size, 22, false, 0, strike(false)),
    make("attack2", bird ? 0.9 : 1.2 * size, 22, false, 0, strike(true)),
    make("shoot", 1.9 * size, 26, false, 0, (t, pose) => {
      if (!ranged || !hm) {
        strike(false)(t, pose);
        return;
      }
      if (bm) bm.idle(t, pose, flying);
      if (airborne) float(t * 2, pose, 0, (p) => hm.shoot(t, p));
      else hm.shoot(t, pose);
      folded(pose);
    }),
    make("cheer", 1.2 * size, 18, true, 0, (t, pose) => {
      if (birdm) birdm.fly(t, pose, 0);
      if (bm) bm.cheer(t, pose, flying);
      if (!hm) return;
      if (airborne) float(t, pose, 0, (p) => hm.cheer(t, p));
      else hm.cheer(t, pose);
      folded(pose);
    }),
    make("die", 1.3 * size, 24, false, 0, fall(false)),
    make("die2", 1.3 * size, 24, false, 0, fall(true)),
  ];
}

export interface BuildOptions {
  /** Which levels of detail to make; all three by default. */
  lods?: readonly Lod[];
  /** Fewer outfits for previews. */
  maxVariants?: number;
}

/** Turns a recipe into meshes and baked animations. Pure: no graphics card, runs in tests too. */
export function buildModel(recipe: ModelRecipe, options: BuildOptions = {}): BakedModel {
  const outfits: Array<HumanOutfit | null> = recipe.human
    ? outfitsOf(recipe).slice(0, options.maxVariants ?? 4)
    : [null];
  // Outfits share a skeleton: wings are the only part that adds joints, so take them from any variant.
  const winged = outfits.find((o) => o?.back === "bat-wings" || o?.back === "feather-wings");
  const lead = winged ?? (outfits[0] as HumanOutfit | null);
  const body = assemble(recipe, lead);
  const wanted = options.lods ?? lods;
  const drafts = outfits.map((outfit) => ({
    outfit,
    meshes: wanted.map((lod) => buildMesh(recipe, body, outfit, lod)),
  }));
  const islands: Island[] = drafts.flatMap((d) => (d.meshes[0] as MeshBuilder).islands);
  const layout = packIslands(islands);
  const variants = drafts.map((d) => ({ outfit: d.outfit, lods: d.meshes.map((m) => m.build(layout)) }));

  const list = clipsOf(body, outfits[0] as HumanOutfit | null);
  const joints = body.rig.joints.length;
  const rows = list.reduce((sum, c) => sum + c.frames, 0);
  const matrices = new Float32Array(new ArrayBuffer(rows * joints * 12 * 4));
  const clips = {} as Record<ClipName, ClipInfo>;
  let row = 0;
  for (const clip of list) {
    clips[clip.name] = {
      name: clip.name,
      start: row,
      frames: clip.frames,
      seconds: clip.seconds,
      loop: clip.loop,
      distance: clip.distance,
    };
    for (let i = 0; i < clip.frames; i++) {
      const pose = new Pose(body.rig);
      // Loops leave out the last frame, because it equals the first one.
      clip.sample(clip.loop ? i / clip.frames : i / (clip.frames - 1), pose);
      pose.write(matrices, row * joints * 12);
      row++;
    }
  }

  const box = (variants[0] as ModelVariant).lods[0]?.boundingBox;
  const { beast, human, bird } = body;
  const height = beast
    ? Math.max(beast.height, ...beast.neckEnds.map((n) => n[1] + 0.2 * beast.s)) + (human ? 0.75 * human.s : 0)
    : human
      ? human.headY + human.headR * 1.68 // long legs and a big head make a figure taller than its build says
      : bird
        ? bird.height
        : (box?.max.y ?? 1);
  const radius = beast
    ? Math.max(0.35, beast.length * 0.36)
    : human
      ? 0.34 * human.s * Math.sqrt(human.build.bulk)
      : (bird?.build.span ?? 1) * 0.34;
  return { recipe, rig: body.rig, clips, matrices, rows, variants, layout, height, radius, flying: body.flying };
}

export type { HumanOutfit, HumanPlace };
