import type { FieldStage } from "@atlas/battle/field";
import { Group, type Mesh } from "three";
import { townHall } from "../town3d/common";
import { Flags } from "../town3d/flags";
import { type Lamp, LampLight } from "../town3d/lamps";
import { Paints, Stuff } from "../town3d/paints";
import { styles } from "../town3d/plan";
import { hourLooks } from "../town3d/sky";
import { Cutaway } from "./cutaway";
import type { Puffs } from "./puffs";

type Castle = NonNullable<FieldStage["castle"]>;
type Spot = readonly [x: number, y: number, z: number];

/** Puffs of smoke over a chimney, a second. The wind takes them away, or they would pile up into a cloud. */
const SMOKE = 0.8;
const WIND = [0.8, 0.9, -0.3] as const;

export interface Keep {
  group: Group;
  /** Opens the hall when it hides somebody. */
  cutaway: Cutaway;
  lamps: Lamp[];
  update(seconds: number, dt: number, puffs: Puffs): void;
  dispose(): void;
}

/**
 * The keep of a castle: the same town hall as in the owner's yard, of the same nation and level. Its door looks at
 * those who come to take it. `light` is that of a night with fires; by day the keep has its own lanterns.
 */
export async function createKeep(
  castle: Castle,
  o: { size: number; enemy: { x: number; y: number }; plain: boolean; light: LampLight | null },
): Promise<Keep> {
  const style = styles[castle.nation ?? "volnytsia"];
  const [x, z] = [castle.x / 100 - o.size / 200, castle.y / 100 - o.size / 200];
  const [dx, dz] = [o.enemy.x - castle.x, o.enemy.y - castle.y];
  // Quarter turns only: it stands on a square.
  const yaw = Math.abs(dz) >= Math.abs(dx) ? (dz >= 0 ? 0 : Math.PI) : (Math.sign(dx) * Math.PI) / 2;
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  const place = ([px, py, pz]: Spot) => ({ x: x + px * cos + pz * sin, y: py, z: z - px * sin + pz * cos });

  const stuff = new Stuff(o.plain);
  townHall(stuff, Math.min(3, castle.hall ?? 1), style, true);
  const cutaway = new Cutaway(
    stuff.houses().map((unit) => ({
      ...unit,
      rings: unit.rings.map((ring) =>
        ring.map(([px, pz]) => {
          const at = place([px, 0, pz]);
          return [at.x, at.z] as const;
        }),
      ),
    })),
  );
  const own = o.light ? null : new LampLight(hourLooks.day.lamps);
  const lamps = (o.light ? hourLooks.night : hourLooks.day).lamps;
  const paints = await Paints.load(lamps, (o.light ?? own) as LampLight, { only: stuff, cuts: cutaway.cuts });
  const group = new Group();
  const walls = paints.build(stuff);
  walls.position.set(x, 0, z);
  walls.rotation.y = yaw;
  const flags = new Flags();
  flags.set(stuff.extras.flags.map((f) => ({ ...place(f.at), big: f.big, color: f.color, edge: f.edge })));
  group.add(walls, flags.mesh);
  const smokes = stuff.extras.smokes.map((s) => ({ ...place(s.at), big: s.big }));

  return {
    group,
    cutaway,
    lamps: stuff.extras.lamps.map((l) => ({ ...place(l.at), big: l.big })),
    update(seconds, dt, puffs) {
      flags.update(seconds);
      for (const s of smokes) if (Math.random() < SMOKE * dt) puffs.add("hearth", s.x, s.y, s.z, WIND, s.big * 0.55);
    },
    dispose() {
      walls.traverse((m) => (m as Mesh).geometry?.dispose());
      paints.dispose();
      flags.dispose();
      own?.dispose();
      cutaway.dispose();
      group.removeFromParent();
    },
  };
}
