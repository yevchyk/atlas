import { describe, expect, it } from "vitest";
import { tradeLegs, tradeOfferSchema } from "./trade";

const to = "00000000-0000-4000-8000-000000000002";

describe("trade offers", () => {
  it("accept positive whole amounts", () => {
    expect(tradeOfferSchema.safeParse({ to, give: { gold: 500 }, want: { wood: 10 } }).success).toBe(true);
    expect(tradeOfferSchema.safeParse({ to, give: { gold: 500 }, want: {} }).success).toBe(true); // a gift
  });

  it("refuse empty, negative, fractional or two-sided resources", () => {
    expect(tradeOfferSchema.safeParse({ to, give: {}, want: {} }).success).toBe(false);
    expect(tradeOfferSchema.safeParse({ to, give: { gold: -5 }, want: {} }).success).toBe(false);
    expect(tradeOfferSchema.safeParse({ to, give: { gold: 1.5 }, want: {} }).success).toBe(false);
    expect(tradeOfferSchema.safeParse({ to, give: { gold: 5 }, want: { gold: 6 } }).success).toBe(false);
    expect(tradeOfferSchema.safeParse({ to: "bob", give: { gold: 5 }, want: {} }).success).toBe(false);
  });

  it("move resources between the two sides and create nothing", () => {
    const { offerer, accepter } = tradeLegs({ gold: 500, gems: 1 }, { wood: 10 });
    expect(offerer).toEqual({ gold: -500, gems: -1, wood: 10 });
    expect(accepter).toEqual({ gold: 500, gems: 1, wood: -10 });
    for (const resource of ["gold", "gems", "wood"] as const) {
      expect((offerer[resource] ?? 0) + (accepter[resource] ?? 0)).toBe(0);
    }
  });
});
