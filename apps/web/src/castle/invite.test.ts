import { describe, expect, it } from "vitest";
import { inviteTo, isInvited } from "./invite";

describe("the way to a yard for a friend", () => {
  const link = inviteTo("82f0", { origin: "https://atlas.example", pathname: "/game/" });

  it("leads to the gate and does not name the place", () => {
    expect(link).toBe("Заходь у мій двір: https://atlas.example/game/#/castle/guest/82f0");
  });

  it("is known on the first screen", () => {
    expect(isInvited(link.slice(link.indexOf("#")))).toBe(true);
    expect(isInvited("#/castle/guest/")).toBe(false);
    expect(isInvited("#/castle")).toBe(false);
  });
});
