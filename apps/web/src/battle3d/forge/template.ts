import type { BakedModel } from "@atlas/models";

/** Colours of the parts in the template, only to tell neighbours apart. */
const tints = ["#7d8f86", "#94866c", "#7f86a0", "#9b7f7a", "#8a9a72", "#8c7f9a"];

/**
 * The sheet an artist paints on: every part of the figure laid flat. Paint over the parts and put the picture
 * back into the forge; whatever stays transparent keeps the colours of the palette.
 */
export function skinTemplate(model: BakedModel, size = 2048): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d");
  if (!c) return canvas;
  const parts = Object.entries(model.layout);
  parts.forEach(([, r], i) => {
    c.fillStyle = `${tints[i % tints.length]}38`;
    c.fillRect(r.x * size, r.y * size, r.w * size, r.h * size);
  });
  c.strokeStyle = "rgba(20, 26, 28, 0.55)";
  c.lineWidth = 1;
  c.beginPath();
  for (const variant of model.variants) {
    const mesh = variant.lods[0];
    const uv = mesh?.getAttribute("uv");
    const index = mesh?.index;
    if (!uv || !index) continue;
    for (let i = 0; i < index.count; i += 3) {
      const corners = [0, 1, 2].map((k) => {
        const v = index.getX(i + k);
        return [uv.getX(v) * size, uv.getY(v) * size] as const;
      });
      corners.forEach(([x, y], k) => {
        if (k === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      });
      c.closePath();
    }
  }
  c.stroke();
  c.font = `${Math.round(size / 90)}px system-ui, sans-serif`;
  c.textBaseline = "top";
  c.lineWidth = 4;
  c.lineJoin = "round";
  c.strokeStyle = "rgba(255, 255, 255, 0.85)";
  c.fillStyle = "#141a1c";
  for (const [key, r] of parts) {
    if (r.w * size < 34) continue;
    const at = [r.x * size + 4, r.y * size + 4] as const;
    const most = r.w * size - 8;
    c.strokeText(key, at[0], at[1], most);
    c.fillText(key, at[0], at[1], most);
  }
  return canvas;
}

/** A picture from the device, made small enough to keep in the browser. */
export async function readSkin(file: Blob, size = 1024): Promise<string> {
  const picture = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const side = Math.min(size, Math.max(picture.width, picture.height));
  canvas.width = canvas.height = side;
  canvas.getContext("2d")?.drawImage(picture, 0, 0, side, side);
  picture.close();
  return canvas.toDataURL("image/webp", 0.9);
}
