import { createRng, type Rng } from "@atlas/shared";
import type { Box } from "../battle3d/town";
import type { Maker } from "./common";
import {
  across,
  barrel,
  brazier,
  door,
  flagpole,
  foot,
  hay,
  lantern,
  logBox,
  octagon,
  plastered,
  post,
  rails,
  rect,
  roofed,
  sack,
  shield,
  steps,
} from "./kit";
import type { Stuff } from "./paints";
import type { Style } from "./plan";

/** Walls as they are built in this land. */
function walls(s: Stuff, rng: Rng, style: Style, b: Box, high: number): void {
  foot(s, b, 0.45, 0.14, "#8d8372");
  if (style.house === "log") logBox(s, b, 0.4, high, "#957a5b", 0.19);
  else if (style.house === "shed") {
    plastered(s, rng, b, 0.1, high, style.wash[1] ?? "#a7a99c", { shape: s.concrete, every: 2.4, lit: 0.5 });
  } else plastered(s, rng, b, 0.1, high, style.wash[1] ?? "#ece0c4", { every: 2.3, lit: 0.6 });
}

/** Spears on a rail, one for everybody who sleeps inside. */
function spears(s: Stuff, x: number, z: number, n: number): void {
  const long = n * 0.34;
  for (const k of [0, 1]) post(s, x + k * long, z, 0, 1.25, 0.12);
  s.logs.dye("#8a6f52").rod([x - 0.2, 1.15, z], [x + long + 0.2, 1.15, z], 0.06, 0.06, 5);
  for (let i = 0; i < n; i++) {
    const at = x + 0.17 + i * 0.34;
    s.logs.dye("#a08763").rod([at, 0, z + 0.5], [at, 2.7, z - 0.12], 0.035, 0.03, 4);
    s.metal.dye("#b9bcbb").rod([at, 2.68, z - 0.12], [at, 3.05, z - 0.19], 0.07, 0.008, 4);
  }
}

/** Straw on a stake: it has been a foe since the morning. */
function dummy(s: Stuff, x: number, z: number): void {
  post(s, x, z, 0, 1.1, 0.12);
  s.thatch.dye("#d3b878").turned(
    x,
    0.85,
    z,
    [
      [0.2, 0],
      [0.36, 0.35],
      [0.27, 0.9],
      [0.12, 1],
      [0.2, 1.18],
      [0.02, 1.42],
    ],
    8,
  );
  s.logs.dye("#7b6248").rod([x - 0.75, 1.5, z], [x + 0.75, 1.5, z], 0.05, 0.05, 5);
}

/**
 * Where squads live: a long house by a yard with straw foes; a wing for the second hundred; an upper floor; a tower
 * for the watch; at last a house on the other side as well, and banners over all of it.
 */
export const barracks: Maker = (s, level, style) => {
  const rng = createRng(137);
  const main = rect(0, -4.6, 5.6, 2.3);
  const top = level > 2 ? 5.7 : 3;
  walls(s, rng, style, main, top);
  roofed(s, style, main, top, 2.6, { eave: 0.8 });
  steps(s, -1.2, -1.9, 1.8, 2);
  door(s, -1.2, -2.24, 0, 1.3, 2.2, 0.3);
  lantern(s, 0.2, 2.4, -2);
  for (const x of [1.6, 3, 4.4]) shield(s, x, 1.7, -2.2, 0, style.cloth, style.metal, 0.46);
  spears(s, -5.2, -1.6, 7);
  rails(s, [
    [-5.4, 6.4],
    [-2, 7.2],
    [2.6, 7.2],
  ]);
  dummy(s, -2.6, 3.4);
  dummy(s, 0.4, 4.2);
  s.extras.folk.push({ at: [-2.6, 0, 4.7], yaw: Math.PI, who: "guard", clip: "attack" });
  barrel(s, 5, -1.4);
  if (level < 2) return;

  const wing = across(6.6, 1.6, 3.2, 1.7);
  walls(s, rng, style, wing, 2.8);
  roofed(s, style, wing, 2.8, 2.1, { eave: 0.7 });
  door(s, 4.86, 2, -Math.PI / 2, 1.1, 2);
  spears(s, 1.4, -0.9, 6);
  hay(s, 3, 6.2, 1.2, 1.9);
  if (level < 3) return;

  // Over the long house there is another floor now, with stairs of its own along the wall.
  for (let i = 0; i < 9; i++) s.planks.dye("#94785a").box(-7.6 + i * 0.32, 0.18 + i * 0.32, -1.9, 0.36, 0.14, 0.95);
  s.planks.box(-4.4, 3, -1.8, 1.7, 0.16, 1.1);
  for (const x of [-5, -3.8]) post(s, x, -1.4, 0, 3, 0.16);
  dummy(s, 2.6, 2.4);
  s.extras.folk.push({ at: [2.6, 0, 3.6], yaw: Math.PI, who: "guard", clip: "attack" });
  brazier(s, -0.8, 1);
  if (level < 4) return;

  // The tower of the watch.
  const [tx, tz, r] = [-7.2, -6.2, 1.7];
  const tone = style.house === "shed" ? "#b3b0a4" : style.house === "log" ? "#d8d3c6" : "#c9bda6";
  octagon(s, tx, tz, r + 0.3, 0, 0.9, s.stone, tone, false);
  octagon(s, tx, tz, r, 0.9, 9.2, style.house === "shed" ? s.concrete : s.stone, tone);
  s.planks.dye("#8c7355").box(tx, 9.2, tz, 4.6, 0.2, 4.6);
  for (const [x, z] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    post(s, tx + x * 1.9, tz + z * 1.9, 9.3, 11.4, 0.16);
  }
  roofed(s, style, rect(tx, tz, 2, 2), 11.4, 1.7, {
    hip: 1.9,
    eave: 0.5,
    as: style.roof === "thatch" ? "shingle" : style.roof,
  });
  s.extras.folk.push({ at: [tx + 0.6, 9.4, tz + 0.9], yaw: 0.4, who: "guard", clip: "idle" });
  sack(s, 5.4, -0.9);
  if (level < 5) return;

  const west = across(-7.4, 2.4, 2.9, 1.6);
  walls(s, rng, style, west, 2.8);
  roofed(s, style, west, 2.8, 2, { eave: 0.7 });
  door(s, -5.76, 2.4, Math.PI / 2, 1.1, 2);
  for (const x of [-3.6, 4]) flagpole(s, x, 6.6, 8.5, style, 0, 1.2);
  for (const x of [-3, -4.4]) shield(s, x, 4.6, -2.2, 0, style.cloth2, style.metal, 0.46);
  brazier(s, 1.6, 0.6);
  s.extras.folk.push({ at: [-3.4, 0, 5.8], yaw: 0, who: "guard", clip: "idle" });
};
