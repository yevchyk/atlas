import type { FieldStructure } from "@atlas/battle/field";
import type { FieldMap } from "@atlas/shared";
import type { Material, Mesh, Object3D, Scene, WebGLRenderer } from "three";
import { type Lamp, LampLight, lampColor, lampHead } from "../town3d/lamps";
import { createSky, hourLooks } from "../town3d/sky";
import { type FieldSky, mood, type Reach } from "./light";
import type { Puffs } from "./puffs";
import { footprint } from "./town";

/** The sky of a night on the field. The moon stands where the sun does by day: painted shadows know one light only. */
export function nightSky(renderer: WebGLRenderer, scene: Scene, reach: Reach): FieldSky {
  const { x, y, z } = mood.sunFrom;
  return createSky(renderer, scene, "night", { ...reach, from: [Math.atan2(x, z), Math.asin(y)] });
}

/** How brightly the windows of a city shine at night. */
export const nightWindows = hourLooks.night.lamps;

interface Fire extends Lamp {
  /** The piece of the fort it burns on: it goes out with it. */
  of?: string;
  /** Flames a second; a lantern has none. */
  flames: number;
}

/** Fires at the walls: on the posts of gates, in towers, beside cannons, along the fence and around the keep. */
function firesOf(map: FieldMap, structures: readonly FieldStructure[]): Fire[] {
  const half = map.size / 200;
  const fires: Fire[] = [];
  let fence = 0;
  for (const { id, kind, a, b } of structures) {
    const [ax, az, bx, bz] = [a.x / 100 - half, a.y / 100 - half, b.x / 100 - half, b.y / 100 - half];
    const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
    if (kind === "archer-tower") fires.push({ of: id, x: ax, y: 7.9, z: az, big: 2.2, flames: 0 });
    else if (kind === "cannon") fires.push({ of: id, x: ax + 3.4, y: 0.7, z: az + 1, big: 1.6, flames: 3 });
    else if (kind === "gate") {
      for (const t of [0.16, 0.84])
        fires.push({ of: id, x: ax + (bx - ax) * t, y: 3.9, z: az + (bz - az) * t, big: 2.2, flames: 4 });
    } else if (kind === "fence" && fence++ % 2 === 0) fires.push({ of: id, x, y: 3.6, z, big: 1.5, flames: 3 });
  }
  for (const keep of map.buildings.filter((b) => b.kind === "castle")) {
    const ring = footprint(keep.outline, map.size);
    const [mx, mz] = [0, 1].map((k) => ring.reduce((s, p) => s + (p[k] as number), 0) / ring.length) as [
      number,
      number,
    ];
    // The hearth of the hall: seen when the roof is opened.
    fires.push({ x: mx, y: 2.6, z: mz, big: 2.4, flames: 0 });
    for (const [x, z] of ring) {
      const out = 1 + 2.4 / Math.max(1, Math.hypot(x - mx, z - mz));
      fires.push({ x: mx + (x - mx) * out, y: 0.7, z: mz + (z - mz) * out, big: 2.6, flames: 5 });
    }
  }
  return fires;
}

/** Lets the warm light of the fires fall on a surface that has been made for the day. */
function warm(material: Material, light: LampLight): void {
  const [before, key] = [material.onBeforeCompile, material.customProgramCacheKey()];
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uLampMap = light.map;
    shader.uniforms.uLampPower = light.power;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${lampHead}`)
      .replace(
        "#include <lights_fragment_begin>",
        `{
          vec3 lampPlace = -vViewPosition * mat3(viewMatrix) + cameraPosition;
          ${lampColor("lampPlace")}
        }
        #include <lights_fragment_begin>`,
      );
  };
  material.customProgramCacheKey = () => `${key}|night`;
}

/** Everything that burns on a field at night. */
export class NightFires {
  readonly light = new LampLight(hourLooks.night.lamps);
  /** Lanterns of the keep: nobody puts them out. */
  lanterns: readonly Lamp[] = [];
  private fires: Fire[] = [];
  private seconds = 0;

  constructor(
    private readonly map: FieldMap,
    private readonly puffs: Puffs,
    scene: Scene,
  ) {
    puffs.tint("#7f93b8");
    scene.add(this.light.glows);
  }

  /** What has been built is lit by the fires from now on; only before the first picture. */
  dress(scene: Scene): void {
    const seen = new Set<Material>();
    scene.traverse((x: Object3D) => {
      const own = (x as Mesh).material;
      for (const m of own ? [own].flat() : []) {
        const lit = "isMeshStandardMaterial" in m || "isMeshLambertMaterial" in m;
        // Buildings of the yard know the lamps already.
        if (!lit || seen.has(m) || m.userData.lamps) continue;
        seen.add(m);
        warm(m, this.light);
      }
    });
  }

  /** Fires go out with what they burn on. */
  sync(structures: readonly FieldStructure[]): void {
    const stands = structures.filter((s) => s.hp > 0 && !s.spent);
    const all = firesOf(this.map, structures);
    const ids = new Set(stands.map((s) => s.id));
    this.fires = all.filter((f) => f.of === undefined || ids.has(f.of));
    this.light.set([...this.fires, ...this.lanterns]);
  }

  /** `dt` is 0 while the battle stands still: the fires do too. */
  update(dt: number): void {
    this.seconds += dt;
    this.light.update(this.seconds);
    for (const f of this.fires) {
      if (Math.random() >= f.flames * dt) continue;
      this.puffs.add("flame", f.x, f.y, f.z, [0, 0, 0], 0.55 + Math.random() * 0.35);
    }
  }

  dispose(): void {
    this.light.dispose();
  }
}
