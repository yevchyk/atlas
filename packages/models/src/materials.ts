import { type ModelRecipe, type ModelSlotId, modelSlotIds } from "@atlas/shared";

/** Materials of a model. Each one is a column of the palette, so recolouring never rebuilds geometry. */
export type SlotId = ModelSlotId;
export const slotIds = modelSlotIds;
export const slotIndex = (id: SlotId): number => slotIds.indexOf(id);

/** Detail tiles laid over the flat colour: weave, mail, fur and so on. */
export const tileIds = [
  "plain",
  "weave",
  "embroidery",
  "leather",
  "mail",
  "lamellar",
  "fur",
  "scales",
  "bark",
  "stone",
  "feathers",
  "wood",
  "membrane",
  "steel",
  "hair",
  "skin",
  "plume",
  "owl",
  "moss",
  "mossy-bark",
] as const;
export type TileId = (typeof tileIds)[number];
export const tileIndex = (id: TileId): number => tileIds.indexOf(id);

/** How each material answers to light: roughness, metalness, glow. */
export const slotSurface: Record<SlotId, { roughness: number; metalness: number; glow: number }> = {
  skin: { roughness: 0.62, metalness: 0, glow: 0 },
  hide: { roughness: 0.8, metalness: 0, glow: 0 },
  hair: { roughness: 0.7, metalness: 0, glow: 0 },
  cloth: { roughness: 0.9, metalness: 0, glow: 0 },
  cloth2: { roughness: 0.9, metalness: 0, glow: 0 },
  trim: { roughness: 0.75, metalness: 0, glow: 0 },
  leather: { roughness: 0.6, metalness: 0, glow: 0 },
  metal: { roughness: 0.36, metalness: 0.85, glow: 0 },
  metal2: { roughness: 0.34, metalness: 0.9, glow: 0 },
  wood: { roughness: 0.8, metalness: 0, glow: 0 },
  bone: { roughness: 0.55, metalness: 0, glow: 0 },
  dark: { roughness: 0.35, metalness: 0.1, glow: 0 },
  glow: { roughness: 0.5, metalness: 0, glow: 0.75 },
};

export type Palette = Record<SlotId, string>;

const base: Palette = {
  skin: "#b98362",
  hide: "#6e4a30",
  hair: "#3a2a20",
  cloth: "#6d6255",
  cloth2: "#8d8472",
  trim: "#a8895a",
  leather: "#5a3d28",
  metal: "#a9adb0",
  metal2: "#b08a45",
  wood: "#6b4a30",
  bone: "#d8cdb4",
  dark: "#191614",
  glow: "#8fd6c4",
};

/** The colours a nation dresses in, after the approved nation portraits. */
export const nationPalettes: Record<ModelRecipe["nation"], Palette> = {
  volnytsia: {
    ...base,
    cloth: "#6e2226",
    cloth2: "#cbbd9f",
    trim: "#8e2b27",
    leather: "#5b3a24",
    metal2: "#c39a4a",
    glow: "#f0b45a",
  },
  zona: {
    ...base,
    cloth: "#5d5f45",
    cloth2: "#7d755c",
    trim: "#a65b3a",
    leather: "#4a3a2b",
    metal: "#83868a",
    metal2: "#8c7142",
    glow: "#6fd8c4",
  },
  kniazivstvo: {
    ...base,
    cloth: "#28303f",
    cloth2: "#c4c6c8",
    trim: "#a98a4c",
    leather: "#3b2f2a",
    metal: "#b6bcc4",
    metal2: "#c2a45c",
    glow: "#9cc4f0",
  },
  wild: { ...base },
};

export function paletteOf(recipe: Pick<ModelRecipe, "nation" | "palette">): Palette {
  return { ...nationPalettes[recipe.nation], ...recipe.palette };
}

/** Flat numbers for the palette texture: rgb (sRGB 0..255) for every slot, in slot order. */
export function paletteBytes(palette: Palette): Uint8Array {
  const out = new Uint8Array(slotIds.length * 4);
  slotIds.forEach((id, i) => {
    const hex = Number.parseInt(palette[id].slice(1), 16);
    out[i * 4] = (hex >> 16) & 255;
    out[i * 4 + 1] = (hex >> 8) & 255;
    out[i * 4 + 2] = hex & 255;
    out[i * 4 + 3] = 255;
  });
  return out;
}
