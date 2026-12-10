import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { cellOf } from "./cells";
import { offsetMeters } from "./geo";
import { checkMovement, movementConfigSchema } from "./movement";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const config = movementConfigSchema.parse(
  JSON.parse(readFileSync(resolve(repoRoot, "content/world/movement.json"), "utf8")),
);

const kyiv = { lat: 50.4501, lng: 30.5234 };
const t0 = Date.UTC(2026, 11, 8, 12);
const MINUTE = 60_000;
const from = { cell: cellOf(kyiv), at: t0 };

describe("checkMovement", () => {
  it("refuses a teleport of 100 km in a minute", () => {
    const result = checkMovement(from, { point: offsetMeters(kyiv, 100_000, 270), at: t0 + MINUTE }, config);
    expect(result.ok).toBe(false);
    expect(result.speedMps).toBeGreaterThan(1000);
  });

  it("accepts walking, cycling, driving and trains", () => {
    expect(checkMovement(from, { point: offsetMeters(kyiv, 100, 0), at: t0 + MINUTE }, config).ok).toBe(true);
    expect(checkMovement(from, { point: offsetMeters(kyiv, 2_000, 0), at: t0 + 5 * MINUTE }, config).ok).toBe(true);
    // Intercity at 160 km/h for an hour.
    expect(checkMovement(from, { point: offsetMeters(kyiv, 160_000, 270), at: t0 + 60 * MINUTE }, config).ok).toBe(
      true,
    );
  });

  it("accepts a long trip after a long pause", () => {
    // Kyiv → Lviv (~470 km) after a two-hour flight-and-taxi.
    const lviv = { lat: 49.8397, lng: 24.0297 };
    expect(checkMovement(from, { point: lviv, at: t0 + 120 * MINUTE }, config).ok).toBe(true);
  });

  it("tolerates GPS jitter and the cell size even with no time passed", () => {
    expect(checkMovement(from, { point: offsetMeters(kyiv, 600, 45), at: t0 }, config).ok).toBe(true);
  });
});
