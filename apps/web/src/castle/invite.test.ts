import { describe, expect, it } from "vitest";
import { invitedTo, inviteTo, isInvited, rematchTo } from "./invite";

describe("the way to a yard for a friend", () => {
  const link = inviteTo("82f0", { origin: "https://atlas.example", pathname: "/game/" });

  it("leads to the gate and does not name the place", () => {
    expect(link).toBe("Заходь у мій двір: https://atlas.example/game/#/castle/guest/82f0");
  });

  it("calls to a return match after a friendly battle", () => {
    const at = { origin: "https://atlas.example", pathname: "/" };
    expect(rematchTo("82f0", { own: 2, foe: 1 }, at)).toBe(
      "Рахунок 2:1. Реванш у моєму дворі: https://atlas.example/#/castle/guest/82f0",
    );
  });

  it("is known on the first screen", () => {
    expect(invitedTo(link.slice(link.indexOf("#")))).toBe("82f0");
    expect(invitedTo("#/castle")).toBeNull();
    expect(isInvited(link.slice(link.indexOf("#")))).toBe(true);
    expect(isInvited("#/castle/guest/")).toBe(false);
    expect(isInvited("#/castle")).toBe(false);
  });
});
