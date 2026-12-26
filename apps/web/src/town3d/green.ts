import { createRng } from "@atlas/shared";
import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  Quaternion,
  type Raycaster,
  Vector3,
} from "three";
import type { Puffs } from "../battle3d/puffs";
import { sound } from "../sound/player";
import { lantern } from "./kit";
import type { Land } from "./land";
import { drop, type Extras, type Paints, Stuff } from "./paints";
import { green, greenPlaces, heights, type Style, stairs } from "./plan";
import { type Limb, type Thing, things } from "./things";
import { Writing } from "./writing";

/** Stones in the ring around one place. */
const stonesEach = 15;
const beesEach = 16;
/** Things are a little bigger than in life: they are looked at from over the wall. */
const scale = 1.25;
/** Seconds a thing takes to settle on its place. */
const settling = 0.5;
/** So long ago that nothing moves of it any more. */
const longAgo = 999;

interface Stand {
  id: string;
  thing: Thing;
  body: Group;
  limbs: Array<{ limb: Limb; group: Group }>;
  writing: Writing | null;
  at: Vector3;
  /** Seconds since it was put here and since it was touched. */
  age: number;
  touched: number;
  /** What is still to come after a touch. */
  next: number;
}

/** What a touch does besides moving: sounds, smoke, sparks. `at` turns metres of the thing into the world. */
const answers: Record<string, (puffs: Puffs, at: (x: number, y: number, z: number) => Vector3) => void> = {
  hives: () => sound.play("magic", { volume: 0.12, rate: 0.5 }),
  skull: () => sound.play("roar", { volume: 0.3, rate: 1.5 }),
  banner: () => sound.play("horn-foe", { volume: 0.22 }),
  cannon: (puffs, at) => {
    sound.play("cannon", { volume: 0.55 });
    const mouth = at(1.95, 1.58, 0);
    const out = at(2.95, 1.78, 0).sub(mouth);
    puffs.add("fire", mouth.x, mouth.y, mouth.z, [out.x * 3, 0.6, out.z * 3], 0.9);
    for (let i = 0; i < 12; i++) {
      const far = 1.5 + i * 0.8;
      puffs.add(
        "powder",
        mouth.x,
        mouth.y,
        mouth.z,
        [out.x * far, 0.4 + (i % 3) * 0.3, out.z * far],
        1.1 + (i % 4) * 0.2,
      );
    }
    puffs.burst("spark", 9, mouth.x, mouth.y, mouth.z, 3.4, 1);
  },
  bunchuk: () => sound.play("hooves", { volume: 0.35 }),
  waymark: () => {
    for (let i = 0; i < 5; i++) sound.play("peg", { volume: 0.35, rate: 0.7 + i * 0.09, wait: i * 0.08 });
  },
  swing: () => {
    sound.play("wind", { volume: 0.25, rate: 1.4 });
    // The beam creaks at every turn.
    for (let i = 0; i < 5; i++)
      sound.play("peg", { volume: 0.3 - i * 0.05, rate: 0.5 + (i % 2) * 0.08, wait: 0.7 + i * 1.5 });
  },
  stork: () => {
    for (let i = 0; i < 9; i++) sound.play("peg", { volume: 0.4, rate: 1.7 + (i % 2) * 0.2, wait: 0.25 + i * 0.11 });
  },
  baba: (puffs, at) => {
    sound.play("blow", { volume: 0.5, rate: 0.55 });
    const foot = at(0, 0.5, 0.4);
    puffs.burst("dust", 7, foot.x, foot.y, foot.z, 1, 0.6);
  },
  cauldron: (puffs, at) => {
    sound.play("magic", { volume: 0.35, rate: 0.8 });
    const brew = at(0, 1.9, 0);
    puffs.burst("heal", 20, brew.x, brew.y, brew.z, 2.2, 1.5);
  },
  star: (puffs, at) => {
    sound.play("coins", { volume: 0.4, rate: 1.2 });
    const middle = at(0, 3.55, 0.2);
    puffs.burst("ember", 22, middle.x, middle.y, middle.z, 3, 1);
  },
};

/** What stands on the green and what surrounds it: the ring of stones of each place, the steps, the lanterns. */
export class Green {
  readonly group = new Group();
  private stands: Array<Stand | null> = greenPlaces.map(() => null);
  private stones: InstancedMesh<BoxGeometry, MeshStandardMaterial>;
  private bees: InstancedMesh<OctahedronGeometry, MeshBasicMaterial>;
  /** Of every ring: how much of it is seen and how warm it is, 0..1. */
  private rings = greenPlaces.map(() => ({ seen: 0, warm: 0 }));
  private laid: Matrix4[] = [];
  private choosing = false;
  private chosen: number | null = null;
  /** The rings are drawn anew only while something changes. */
  private stirs = true;
  private readonly places: Vector3[];
  /** Names of places for the arrows of the signpost. Only the owner's own device has them. */
  words: readonly string[] = [];
  /** A thing has come to its place: its shadow can be drawn. */
  onSettled: (() => void) | null = null;

  constructor(
    private readonly land: Land,
    private readonly paints: Paints,
    private readonly style: Style,
  ) {
    this.places = greenPlaces.map(([x, z]) => new Vector3(x, land.heightAt(x, z), z));
    const count = greenPlaces.length * stonesEach;
    const stone = new BoxGeometry(1, 1, 1, 1, 1, 1);
    // The upper face is smaller: stones, not bricks.
    const corners = stone.getAttribute("position");
    for (let i = 0; i < corners.count; i++) {
      if (corners.getY(i) > 0) corners.setXYZ(i, corners.getX(i) * 0.74, corners.getY(i), corners.getZ(i) * 0.7);
    }
    stone.computeVertexNormals();
    this.stones = new InstancedMesh(stone, new MeshStandardMaterial({ roughness: 0.92 }), count);
    this.stones.receiveShadow = this.stones.castShadow = true;
    this.stones.frustumCulled = false;
    this.lay();
    this.bees = new InstancedMesh(new OctahedronGeometry(0.075), new MeshBasicMaterial({ color: "#d99a2b" }), beesEach);
    this.bees.frustumCulled = false;
    this.bees.visible = false;
    this.group.add(this.stones, this.bees);
  }

  private lay(): void {
    const rng = createRng(733);
    const [turn, up] = [new Quaternion(), new Vector3(0, 1, 0)];
    const shades = ["#cfc5b0", "#bdb29d", "#ddd3be", "#c4b9a2"];
    for (const [k, { x, z }] of this.places.entries()) {
      for (let i = 0; i < stonesEach; i++) {
        const a = ((i + (rng.next() - 0.5) * 0.4) / stonesEach) * Math.PI * 2;
        const r = green.reach * (0.95 + rng.next() * 0.08);
        const [px, pz] = [x + Math.sin(a) * r, z + Math.cos(a) * r];
        turn.setFromAxisAngle(up, a + (rng.next() - 0.5) * 0.5);
        const m = new Matrix4().compose(
          new Vector3(px, this.land.heightAt(px, pz) + 0.09, pz),
          turn,
          new Vector3(0.5 + rng.next() * 0.32, 0.24 + rng.next() * 0.14, 0.34 + rng.next() * 0.16),
        );
        this.laid.push(m);
        this.stones.setColorAt(k * stonesEach + i, new Color(shades[(i + k) % shades.length]));
      }
    }
  }

  /** The steps and the lanterns, of the common materials. */
  static build(s: Stuff): void {
    const { x, foot, top, wide } = stairs;
    const n = 20;
    const [rise, run] = [(heights.middle - heights.low) / n, (foot - top) / n];
    for (let i = 0; i < n; i++) {
      const y = heights.low + rise * i;
      s.stone
        .dye(i % 3 ? "#b5aa98" : "#c2b7a4", 0.94 + ((i * 7) % 4) * 0.03)
        .box(x, y - 0.5, foot - run * (i + 0.5), wide - ((i * 5) % 3) * 0.05, rise + 0.5, run + 0.05);
    }
    for (const k of [-1, 1]) {
      const side = x + k * (wide / 2 + 0.2);
      s.stone.dye("#a89d8b");
      for (let i = 0; i < n; i += 2) {
        s.stone.box(side, heights.low + rise * i - 0.6, foot - run * (i + 1), 0.42, rise * 2 + 1.02, run * 2 + 0.04);
      }
      for (const [z, y] of [
        [foot + 0.35, heights.low],
        [top - 0.3, heights.middle],
      ] as const) {
        s.stone.dye("#bdb29d").box(side, y - 0.4, z, 0.62, 1.55, 0.62, 0, 0.9);
        s.stone.dye("#cfc5b0").box(side, y + 1.15, z, 0.74, 0.16, 0.74);
        lantern(s, side, y + 1.42, z, 1.7);
      }
    }
    for (const [dx, z] of [
      [-1.9, 40.1],
      [2.3, 40.1],
      [-2.2, 47.2],
      [1.4, 47.2],
    ] as const) {
      const [px, y] = [x + dx, heights.low];
      s.logs.dye("#6f5d4a").rod([px, y - 0.3, z], [px, y + 1.7, z], 0.1, 0.075, 6);
      s.shingle.dye("#cbb79c").turned(
        px,
        y + 2.1,
        z,
        [
          [0.3, 0],
          [0.02, 0.24],
        ],
        6,
      );
      lantern(s, px, y + 1.74, z, 1.9);
    }
  }

  /**
   * What stands where; an unknown thing is an empty place. Things that come while somebody looks (`live`) settle
   * down before their eyes. Says whether anything has changed.
   */
  set(ids: ReadonlyArray<string | null>, live: boolean): boolean {
    let changed = false;
    this.places.forEach((at, i) => {
      const id = ids[i] ?? null;
      const old = this.stands[i] ?? null;
      if ((old?.id ?? null) === id) return;
      old?.writing?.dispose();
      if (old) drop(old.body);
      this.stands[i] = null;
      changed = true;
      const make = id === null ? undefined : things[id];
      if (id === null || !make) return;
      const thing = make(this.style);
      // Its own lantern on a stone, on the side of the path: at night the thing is seen too.
      const beside = i % 2 === 0 ? 1.62 : -1.62;
      thing.body.stone.dye("#a89d8b").box(beside, -0.1, 1.5, 0.5, 0.5, 0.44, 0.4, 0.8);
      lantern(thing.body, beside, 0.62, 1.5, 1.35);
      for (const l of thing.body.extras.lamps) l.at = [l.at[0] * scale, l.at[1] * scale, l.at[2] * scale];
      const body = this.paints.build(thing.body);
      const limbs = thing.limbs.map((limb) => {
        const group = this.paints.build(limb.stuff);
        body.add(group);
        return { limb, group };
      });
      const writing =
        thing.boards && this.words.length > 0
          ? new Writing(
              this.words,
              thing.boards,
              limbs.map((l) => l.group),
            )
          : null;
      body.position.copy(at);
      body.rotation.y = this.yawOf(i, thing);
      this.group.add(body);
      this.stands[i] = { id, thing, body, limbs, writing, at, age: live ? 0 : longAgo, touched: longAgo, next: 0 };
    });
    this.stirs = this.stirs || changed;
    return changed;
  }

  /** Everything looks a little towards the path. */
  private yawOf(place: number, { yaw }: Thing): number {
    return place % 2 === 0 ? yaw : -yaw;
  }

  /** Lamps and other living things of what stands here, for `Life`. */
  *extras(): Iterable<{ id: string; extras: Extras; x: number; y: number; z: number; yaw: number }> {
    for (const [i, s] of this.stands.entries()) {
      if (s)
        yield {
          id: `green-${i}`,
          extras: s.thing.body.extras,
          x: s.at.x,
          y: s.at.y,
          z: s.at.z,
          yaw: this.yawOf(i, s.thing),
        };
      else yield { id: `green-${i}`, extras: new Stuff().extras, x: 0, y: 0, z: 0, yaw: 0 };
    }
  }

  /** While the things are being placed, empty places show their rings and the chosen one is warm. */
  choose(on: boolean, place: number | null): void {
    this.choosing = on;
    this.chosen = on ? place : null;
    this.stirs = true;
  }

  /** Only the things, as on a postcard, and no names of places. Call again with `false` to have the rest back. */
  bare(on: boolean): void {
    for (const stand of this.stands) stand?.writing?.show(!on);
    if (!on) {
      this.stirs = true;
      this.draw(1);
      return;
    }
    this.rings.forEach((r, i) => {
      if (!this.stands[i]) r.seen = 0;
      r.warm = 0;
    });
    this.write();
  }

  /** The thing or the place under a finger. `thick` is how wide a finger is there, metres for a metre of distance. */
  hit(ray: Raycaster, thick: number): number | null {
    let [best, least] = [null as number | null, Number.POSITIVE_INFINITY];
    const [low, high, on] = [new Vector3(), new Vector3(), new Vector3()];
    for (const [i, at] of this.places.entries()) {
      const stand = this.stands[i];
      if (!stand && !this.choosing) continue;
      low.copy(at);
      high.copy(at).setY(at.y + (stand ? stand.thing.tall * scale * 0.85 : 0.1));
      const off = Math.sqrt(ray.ray.distanceSqToSegment(low, high, on));
      const reach = Math.max(this.choosing ? green.reach : 1.2, on.distanceTo(ray.ray.origin) * thick);
      if (off < reach && off < least) [best, least] = [i, off];
    }
    return best;
  }

  /** East and south of a place. */
  where(place: number): readonly [number, number] {
    const at = this.places[place] ?? (this.places[0] as Vector3);
    return [at.x, at.z];
  }

  /** What stands on a place. */
  at(place: number): string | null {
    return this.stands[place]?.id ?? null;
  }

  /** Whether there is something to read there. */
  written(place: number): boolean {
    return this.stands[place]?.writing != null;
  }

  /** Over the head of the thing, or over the middle of an empty ring. */
  over(place: number, out: Vector3): Vector3 {
    const at = this.places[place] ?? (this.places[0] as Vector3);
    return out.set(at.x, at.y + (this.stands[place]?.thing.tall ?? 0.2) * scale, at.z);
  }

  touch(place: number, puffs: Puffs): void {
    const stand = this.stands[place];
    if (!stand) return;
    stand.touched = 0;
    stand.body.updateMatrixWorld();
    answers[stand.id]?.(puffs, (x, y, z) => stand.body.localToWorld(new Vector3(x, y, z)));
  }

  update(dt: number, time: number, puffs: Puffs): void {
    let hive: Stand | null = null;
    for (const s of this.stands) {
      if (!s) continue;
      s.age += dt;
      s.touched += dt;
      if (s.thing.bees) hive = s;
      // It comes down from a hand's height and gives a little.
      const t = Math.min(1, s.age / settling);
      const fall = t < 0.55 ? 1 - (t / 0.55) ** 2 : 0;
      const give = t > 0.55 && t < 1 ? Math.sin(((t - 0.55) / 0.45) * Math.PI) * 0.09 : 0;
      s.body.position.y = s.at.y + fall * 1.5;
      s.body.scale.set(1 + give * 0.6, 1 - give, 1 + give * 0.6).multiplyScalar(scale);
      if (s.age - dt < settling && s.age >= settling) this.onSettled?.();
      if (s.age - dt < settling * 0.55 && s.age >= settling * 0.55) {
        sound.play("blow", { volume: 0.5, rate: 0.8 });
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const [px, pz] = [Math.sin(a), Math.cos(a)];
          puffs.add("dust", s.at.x + px * 1.3, s.at.y + 0.2, s.at.z + pz * 1.3, [px * 1.8, 0.4, pz * 1.8], 0.8);
        }
      }
      for (const { limb, group } of s.limbs) {
        const { turn, move } = limb.pose(time, Math.min(longAgo, s.touched));
        group.position.set(limb.at[0] + (move?.[0] ?? 0), limb.at[1] + (move?.[1] ?? 0), limb.at[2] + (move?.[2] ?? 0));
        group.rotation.set(turn?.[0] ?? 0, turn?.[1] ?? 0, turn?.[2] ?? 0);
      }
      if (s.thing.steam) {
        s.next -= dt;
        if (s.next <= 0) {
          s.next = 0.22 + Math.random() * 0.2;
          const [x, y, z] = s.thing.steam;
          const j = () => (Math.random() - 0.5) * 1.1;
          puffs.add("heal", s.at.x + x + j(), s.at.y + y * scale, s.at.z + z + j(), [j() * 0.4, 0.9, j() * 0.4], 1.3);
        }
      }
    }
    this.swarm(hive, time);
    this.draw(1 - Math.exp(-dt * 13));
  }

  private swarm(hive: Stand | null, time: number): void {
    this.bees.visible = hive !== null;
    if (!hive) return;
    const wild = Math.exp(-Math.min(hive.touched, 9) * 0.7);
    const m = new Matrix4();
    for (let i = 0; i < beesEach; i++) {
      const [a, b] = [time * (1.1 + (i % 5) * 0.23) * (1 + wild * 0.2) + i * 2.4, time * (1.7 + (i % 3) * 0.4) + i];
      const r = 0.75 + (i % 4) * 0.28 + 0.35 * Math.sin(b * 0.7) + wild * 1.1;
      m.makeTranslation(
        hive.at.x + Math.sin(a) * r,
        hive.at.y + 1.25 + Math.sin(b) * 0.55 + (i % 3) * 0.25 + wild * 0.7,
        hive.at.z + 0.35 + Math.cos(a) * r,
      );
      this.bees.setMatrixAt(i, m);
    }
    this.bees.instanceMatrix.needsUpdate = true;
  }

  private draw(ease: number): void {
    if (!this.stirs) return;
    let moving = false;
    this.rings.forEach((r, i) => {
      const seen = this.stands[i] || this.choosing ? 1 : 0;
      const warm = this.chosen === i ? 1 : 0;
      r.seen += (seen - r.seen) * ease;
      r.warm += (warm - r.warm) * ease;
      if (Math.abs(seen - r.seen) + Math.abs(warm - r.warm) > 0.004) moving = true;
      else [r.seen, r.warm] = [seen, warm];
    });
    this.write();
    this.stirs = moving;
  }

  private write(): void {
    const [m, down, shade] = [new Matrix4(), new Matrix4(), new Color()];
    const shades = ["#cfc5b0", "#bdb29d", "#ddd3be", "#c4b9a2"];
    this.rings.forEach(({ seen, warm }, k) => {
      down.makeTranslation(0, (seen - 1) * 0.45, 0);
      for (let i = 0; i < stonesEach; i++) {
        const n = k * stonesEach + i;
        this.stones.setMatrixAt(n, m.copy(down).multiply(this.laid[n] as Matrix4));
        shade.set(shades[(i + k) % shades.length] as string);
        shade.r *= 1 + warm * 2.2;
        shade.g *= 1 + warm * 1.15;
        shade.b *= 1 - warm * 0.1;
        this.stones.setColorAt(n, shade);
      }
    });
    this.stones.instanceMatrix.needsUpdate = true;
    if (this.stones.instanceColor) this.stones.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    for (const s of this.stands) {
      s?.writing?.dispose();
      if (s) drop(s.body);
    }
    this.stones.geometry.dispose();
    this.stones.material.dispose();
    this.stones.dispose();
    this.bees.geometry.dispose();
    this.bees.material.dispose();
    this.bees.dispose();
  }
}
