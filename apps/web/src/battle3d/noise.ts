import { type FieldEvent, type FieldSide, type FieldView, type Squad, zealOf } from "@atlas/battle/field";
import { sound } from "../sound/player";
import type { SoundName } from "../sound/synth";
import type { Armies, Body } from "./armies";
import type { FieldCamera } from "./camera";

/** Everything a battle needs, in the order it is needed. */
const needed: SoundName[] = [
  "horn",
  "horn-foe",
  "drums",
  "wind",
  "order",
  "cry",
  "hooves",
  "arrows",
  "shot",
  "clash",
  "crowd",
  "blade",
  "blow",
  "cannon",
  "breach",
  "roar",
  "fire",
  "magic",
];

/** Metres from the eye at which a sound is as loud as it can be. */
const near = 34;

/** What is heard on the field: the closer the eye, the louder. Told by the events of the engine. */
export class BattleNoise {
  private begun = false;
  /** Squads that strike with zeal now. */
  private lit = new Set<string>();

  constructor(
    private readonly armies: Armies,
    private readonly camera: FieldCamera,
    private readonly side: FieldSide,
    private readonly half: number,
  ) {}

  prepare(): Promise<void> {
    return sound.prepare(needed);
  }

  /** Loudness and side of a place on the field. */
  private ear(x: number, z: number): { volume: number; pan: number } {
    const eye = this.camera.camera.position;
    const away = Math.hypot(x - eye.x, eye.y, z - eye.z);
    const { turn } = this.camera;
    const right = (x - eye.x) * Math.cos(turn) - (z - eye.z) * Math.sin(turn);
    return { volume: Math.min(1, (near / Math.max(near, away)) ** 1.25), pan: right / Math.max(20, away) };
  }

  private at(id: string): Body | undefined {
    return this.armies.bodies.get(id);
  }

  /** The state after a tick; `seconds` is how long it takes on the screen. */
  sync(battle: FieldView, seconds: number, events: readonly FieldEvent[]): void {
    if (battle.phase === "fight" && !this.begun) {
      this.begun = true;
      // Only a battle that has just begun: somebody who comes back hears what goes on.
      if (battle.tick <= 1) {
        sound.play("drums");
        sound.play("horn", { wait: 0.9 });
        sound.play("horn-foe", { wait: 3.4, volume: 0.6 });
        sound.shake([30, 60, 30, 60, 90]);
      }
    }
    const span = Math.max(0.2, seconds);
    let shaken = 0;
    for (const e of events) shaken = Math.max(shaken, this.hear(e, battle, span));
    this.cries(battle);
    if (shaken > 0) sound.shake(shaken);
  }

  /** A squad that has just heard the word answers it; large beasts roar. */
  private cries(battle: FieldView): void {
    for (const s of battle.squads) {
      const lit = s.status === "line" && zealOf(battle, s).blows > 0;
      if (lit === this.lit.has(s.id)) continue;
      if (!lit) {
        this.lit.delete(s.id);
        continue;
      }
      this.lit.add(s.id);
      const b = this.at(s.id);
      if (!b) continue;
      const way = this.ear(b.x, b.z);
      const own = s.side === this.side;
      const beast = b.crowd.model.height > 3;
      sound.play(beast ? "roar" : "cry", {
        ...way,
        volume: own ? Math.max(0.55, way.volume) : way.volume * 0.8,
        rate: (own ? 0.96 : 0.8) + Math.random() * 0.12,
      });
    }
  }

  /** Plays one event; the answer is how strongly it is felt in the hand, milliseconds. */
  private hear(e: FieldEvent, battle: FieldView, span: number): number {
    const some = (n: number, name: SoundName, way: { volume: number; pan: number }, spread = span * 0.8) => {
      for (let i = 0; i < n; i++)
        sound.play(name, { ...way, wait: Math.random() * spread, rate: 0.84 + Math.random() * 0.36 });
    };
    if (e.type === "clash") {
      const b = this.at(e.b);
      if (!b) return 0;
      const way = this.ear(b.x, b.z);
      sound.play("clash", { ...way, rate: e.charge ? 0.88 : 1.05 });
      const beast = [this.at(e.a), b].find((x) => x && x.crowd.model.height > 3);
      if (beast) sound.play("roar", { ...way, wait: 0.15, rate: 2.6 / Math.max(2, beast.crowd.model.height ** 0.75) });
      return e.charge && (b.side === this.side || this.at(e.a)?.side === this.side) ? 45 : 0;
    }
    if (e.type === "hit") {
      if (e.how === "cannon" || e.how === "tower") {
        const from = battle.structures.find((s) => s.id === e.from);
        if (!from) return 0;
        const way = this.ear(from.a.x / 100 - this.half, from.a.y / 100 - this.half);
        if (e.how === "tower") some(2, "arrows", way);
        else sound.play("cannon", { ...way, volume: Math.max(0.35, way.volume) });
        return e.how === "cannon" && this.at(e.to)?.side === this.side ? 60 : 0;
      }
      const b = this.at(e.from) ?? this.at(e.to);
      if (!b) return 0;
      const way = this.ear(b.x, b.z);
      if (e.how === "melee") {
        some(3, "blade", way);
        some(2, "blow", way);
      } else if (e.how === "ranged") {
        const weapon = b.crowd.model.recipe.human?.parts.main;
        if (weapon === "musket" || weapon === "rifle") some(Math.min(7, 2 + Math.round(b.count / 6)), "shot", way);
        else some(3, "arrows", way);
      } else if (e.how === "gun") {
        if (b.troop.shot?.walls === 0) some(4, "arrows", way);
        else sound.play("cannon", way);
      } else if (e.how === "skill") {
        some(3, "blow", way);
      } else if (e.how === "magic") sound.play("magic", { ...way, volume: way.volume * 0.7, rate: 0.8 });
      else if (e.how === "fire") sound.play("fire", way);
      else sound.play("breach", { ...way, volume: way.volume * 0.5, rate: 1.5 });
      return 0;
    }
    if (e.type === "shell" || e.type === "skill") {
      const b = this.at(e.type === "shell" ? e.from : e.squad);
      if (!b) return 0;
      const way = this.ear(b.x, b.z);
      if (e.type === "shell") sound.play("cannon", way);
      else sound.play("magic", { ...way, volume: way.volume * 0.6, rate: 1.25 });
      return e.type === "skill" && b.side === this.side ? 20 : 0;
    }
    if (e.type === "breach") {
      const s = battle.structures.find((x) => x.id === e.structure);
      const way = s ? this.ear(s.a.x / 100 - this.half, s.a.y / 100 - this.half) : { volume: 0.6, pan: 0 };
      // The fall of a gate is heard from anywhere on the field.
      sound.play("breach", { ...way, volume: Math.max(0.55, way.volume) });
      return 120;
    }
    if (e.type === "cast") {
      sound.play(e.spell === "fire-rain" ? "fire" : "magic", { volume: 0.8 });
      return e.side === this.side ? 25 : 0;
    }
    if (e.type === "fled" || e.type === "dead") return this.at(e.squad)?.side === this.side ? 70 : 0;
    if (e.type === "over") {
      sound.hush();
      sound.play(e.winner === this.side ? "victory" : "defeat", { wait: 0.4 });
      return 200;
    }
    return 0;
  }

  /** Every frame: riders on the move, the crowd that fights, the wind. */
  update(battle: FieldView | null, still: boolean): void {
    if (!battle || battle.phase === "over") return;
    let [hooves, crowd] = [0, 0];
    if (!still) {
      for (const b of this.armies.bodies.values()) {
        if (b.count === 0 || b.gone) continue;
        const { volume } = this.ear(b.x, b.z);
        if (b.troop.class === "cavalry" && b.speed > 1.2) hooves += volume * Math.min(1, b.count / 14);
        if (fights(b.squad)) crowd += volume * 0.45;
      }
    }
    sound.hum("hooves", Math.min(1, hooves));
    sound.hum("crowd", Math.min(1, crowd));
    sound.hum("wind", 0.7);
  }

  dispose(): void {
    sound.hush();
  }
}

const fights = (s: Squad) => s.fighting !== null && s.fighting !== undefined;
