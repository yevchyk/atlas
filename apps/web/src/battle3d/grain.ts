import { createRng } from "@atlas/shared";

/** Noise that repeats every `period` cells, 0..1. */
export function noiseField(seed: number, period: number): (x: number, y: number) => number {
  const rng = createRng(seed);
  const grid = Float32Array.from({ length: period * period }, () => rng.int(0, 1023) / 1023);
  const wrap = (i: number) => ((i % period) + period) % period;
  const at = (x: number, y: number) => grid[wrap(y) * period + wrap(x)] as number;
  return (x, y) => {
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - x0, y - y0];
    const [sx, sy] = [fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)];
    const top = at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx;
    const low = at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx;
    return top * (1 - sy) + low * sy;
  };
}
