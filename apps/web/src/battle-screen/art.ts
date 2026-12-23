import { assetManifestSchema, type Creature } from "@atlas/shared";
import manifestJson from "../../../../assets/manifest.json";
import { playerCreature } from "../ugc/playerCreatures";

/**
 * Finds the art a creature has in assets/manifest.json. Code never names art files: Codex drops new
 * art in place of the placeholders and registers it in the manifest, and the battle screen picks it up.
 *
 * - `sprite-<creatureId>` (kind "sprite"): a Phaser / TexturePacker JSON Hash atlas, the .png next to
 *   the .json, with frames named after the animations (see `animationFrames`).
 * - otherwise the creature's portrait from content (`art.portrait`), drawn with simple tweens.
 */
const manifest = assetManifestSchema.parse(manifestJson);
const assetById = new Map(manifest.assets.map((asset) => [asset.id, asset]));

const assetUrls = import.meta.glob("../../../../assets/creatures/**/*.{png,svg,json}", {
  query: "?url",
  import: "default",
  eager: true,
}) as Record<string, string>;

const creatureFiles = import.meta.glob("../../../../content/creatures/*.json", {
  import: "default",
  eager: true,
}) as Record<string, Creature>;
const creatureById = new Map(Object.values(creatureFiles).map((creature) => [creature.id, creature]));

/** The served URL of an asset (small files come inlined as data: URLs). */
const urlOf = (path: string): string | undefined => assetUrls[`../../../../${path}`];

export interface CreatureArt {
  portrait: { key: string; url: string; svg: boolean };
  atlas?: { key: string; png: string; json: string };
}

/** The animations a sprite atlas may hold. Missing ones fall back to tweens on the still frame. */
export const spriteAnimations = ["idle", "attack", "hit", "death", "ability"] as const;
export type SpriteAnimation = (typeof spriteAnimations)[number];

export function creatureArt(creatureId: string): CreatureArt {
  // Player cards: the uploaded art from the game server.
  const uploaded = !creatureById.has(creatureId) ? playerCreature(creatureId)?.art.url : undefined;
  if (uploaded) return { portrait: { key: `portrait:${creatureId}`, url: uploaded, svg: false } };
  const portraitId = creatureById.get(creatureId)?.art.portrait ?? "portrait-placeholder";
  const portrait = assetById.get(portraitId) ?? assetById.get("portrait-placeholder");
  const portraitUrl = (portrait && urlOf(portrait.path)) ?? "";
  const art: CreatureArt = {
    portrait: { key: `portrait:${portrait?.id ?? "none"}`, url: portraitUrl, svg: !!portrait?.path.endsWith(".svg") },
  };
  const sprite = assetById.get(`sprite-${creatureId}`);
  if (sprite?.kind === "sprite" && sprite.path.endsWith(".json")) {
    const json = urlOf(sprite.path);
    const png = urlOf(sprite.path.replace(/\.json$/, ".png"));
    if (json && png) art.atlas = { key: `sprite:${creatureId}`, png, json };
  }
  return art;
}

/**
 * Frames of one animation in an atlas, in order: a frame named exactly like the animation, or the
 * animation's name followed by "-", "_" or "/" and a number (`attack-0`, `attack_01`, `attack/2`).
 */
export function animationFrames(frameNames: readonly string[], animation: SpriteAnimation): string[] {
  const pattern = new RegExp(`^${animation}(?:[-_/](\\d+))?(?:\\.png)?$`);
  return frameNames
    .map((name) => ({ name, match: pattern.exec(name) }))
    .filter((entry): entry is { name: string; match: RegExpExecArray } => entry.match !== null)
    .sort((x, y) => Number(x.match[1] ?? -1) - Number(y.match[1] ?? -1))
    .map((entry) => entry.name);
}
