import type { HomeField } from "@atlas/battle/field";
import type { FieldMap } from "@atlas/shared";

/** Streets, water and houses from above. */
export function drawLand(map: FieldMap, pixels: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = pixels;
  const c = canvas.getContext("2d");
  if (!c) return canvas;
  const k = pixels / map.size;
  const trace = (flat: readonly number[]) => {
    c.beginPath();
    for (let i = 0; i + 1 < flat.length; i += 2) c.lineTo((flat[i] as number) * k, (flat[i + 1] as number) * k);
  };
  c.fillStyle = "#4a5440";
  c.fillRect(0, 0, pixels, pixels);
  const fill = (list: readonly (readonly number[])[], color: string) => {
    c.fillStyle = color;
    for (const p of list) {
      trace(p);
      c.fill();
    }
  };
  fill(map.parks, "#3f5a3c");
  fill(map.squares, "#8b8371");
  for (const s of map.streets) {
    trace(s.line);
    c.strokeStyle = s.kind === "path" ? "#6d6450" : "#8b8371";
    c.lineWidth = Math.max(1, s.width * k);
    c.stroke();
  }
  fill(map.water, "#2e5a66");
  for (const b of map.bridges) {
    trace(b.line);
    c.strokeStyle = "#b08a5c";
    c.lineWidth = b.width * k;
    c.stroke();
  }
  fill(
    map.buildings.map((b) => b.outline),
    "#28302f",
  );
  return canvas;
}

/** The player's own street on a card: the plan of the block with the castle as a golden diamond on it. */
export function planOf({ map, castle }: HomeField, pixels = 348): string {
  const canvas = drawLand(map, pixels);
  const c = canvas.getContext("2d");
  if (!c) return "";
  const [x, y, r] = [(castle.x / map.size) * pixels, (castle.y / map.size) * pixels, pixels / 22];
  c.beginPath();
  for (const [dx, dy] of [
    [0, -r],
    [r, 0],
    [0, r],
    [-r, 0],
  ] as const)
    c.lineTo(x + dx, y + dy);
  c.closePath();
  c.fillStyle = "#eac17f";
  c.strokeStyle = "#211d19";
  c.lineWidth = r / 2.4;
  c.stroke();
  c.fill();
  return canvas.toDataURL();
}
