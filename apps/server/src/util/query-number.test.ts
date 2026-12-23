import { describe, expect, it } from "vitest";
import { z } from "zod";
import { queryNumber } from "./query-number";

describe("queryNumber", () => {
  const lat = queryNumber(z.number().min(-90).max(90));

  it("reads numbers from query text", () => {
    expect(lat.parse("50.45")).toBe(50.45);
    expect(lat.parse(" -90 ")).toBe(-90);
    expect(lat.parse("1e1")).toBe(10);
  });

  it("refuses empty, blank, non-numeric and non-finite values instead of reading them as 0", () => {
    for (const value of ["", "   ", "abc", "Infinity", "NaN", "0x", ["1"], 1, null, undefined]) {
      expect({ value, ok: lat.safeParse(value).success }).toEqual({ value, ok: false });
    }
  });

  it("checks the inner schema after coercing", () => {
    expect(lat.safeParse("91").success).toBe(false);
    expect(queryNumber(z.number().int()).safeParse("1.5").success).toBe(false);
  });

  it("works with optional and default", () => {
    const query = z.object({ limit: queryNumber(z.number().int().min(1)).default("50"), page: lat.optional() });
    expect(query.parse({})).toEqual({ limit: 50 });
    expect(query.safeParse({ limit: "" }).success).toBe(false);
  });
});
