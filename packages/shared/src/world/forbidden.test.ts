import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { forbiddenConfigSchema, requiredForbiddenZones } from "./forbidden";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const raw = JSON.parse(readFileSync(resolve(repoRoot, "content/world/forbidden.json"), "utf8"));

describe("content/world/forbidden.json", () => {
  it("is valid", () => {
    const result = forbiddenConfigSchema.safeParse(raw);
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  it("covers every required category", () => {
    const ids = forbiddenConfigSchema.parse(raw).zones.map((z) => z.id);
    for (const id of requiredForbiddenZones) expect(ids).toContain(id);
  });

  it("rejects point zones without a buffer", () => {
    const broken = structuredClone(raw);
    broken.zones.push({
      id: "x",
      name: "x",
      sources: ["point"],
      match: [{ key: "a", values: ["b"] }],
      bufferMeters: 0,
    });
    expect(forbiddenConfigSchema.safeParse(broken).success).toBe(false);
  });
});
