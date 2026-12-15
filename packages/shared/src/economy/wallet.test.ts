import { describe, expect, it } from "vitest";
import { resourceIds } from "../content/schemas";
import { emptyBalances, walletChangesSchema, walletReasonSchema } from "./wallet";

const accepts = (changes: unknown) => walletChangesSchema.safeParse(changes).success;

describe("walletChangesSchema", () => {
  it("accepts credits and debits of known resources", () => {
    expect(walletChangesSchema.parse({ gold: 10, wood: -3 })).toEqual({ gold: 10, wood: -3 });
  });

  it("refuses an operation that changes nothing", () => {
    expect(accepts({})).toBe(false);
    expect(accepts({ gold: 0, wood: 0 })).toBe(false);
    expect(accepts({ gold: 0, wood: 1 })).toBe(true);
  });

  it("refuses unknown resources", () => {
    expect(accepts({ plutonium: 5 })).toBe(false);
  });

  it("refuses amounts that are not exact integers", () => {
    for (const amount of [1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, "5", null]) {
      expect(accepts({ gold: amount }), String(amount)).toBe(false);
    }
  });
});

describe("emptyBalances", () => {
  it("has a zero for every resource", () => {
    expect(emptyBalances()).toEqual(Object.fromEntries(resourceIds.map((id) => [id, 0])));
  });

  it("gives a fresh object each time", () => {
    emptyBalances().gold = 100;
    expect(emptyBalances().gold).toBe(0);
  });
});

describe("walletReasonSchema", () => {
  it("only knows the listed codes", () => {
    expect(walletReasonSchema.safeParse("trade").success).toBe(true);
    expect(walletReasonSchema.safeParse("because").success).toBe(false);
  });
});
