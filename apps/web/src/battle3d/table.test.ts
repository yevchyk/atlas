import type { HomeField } from "@atlas/battle/field";
import { describe, expect, it } from "vitest";
import { nextField } from "./Table";

const street = {
  map: { city: "Полтава", name: "вулиця Дмитра Коряка" },
  castle: { x: 16_000, y: 16_000 },
} as unknown as HomeField;

describe("the next field on the table", () => {
  it("is the player's own street first, once their castle stands", () => {
    expect(nextField([], street)?.id).toBe("home-streets");
    expect(nextField(["home-streets"], street)?.id).toBe("basiv-kut-meadow");
  });

  it("is never a street that nobody has", () => {
    expect(nextField([], "none")?.id).toBe("basiv-kut-meadow");
    expect(nextField([], "lost")?.id).toBe("basiv-kut-meadow");
    const all = ["basiv-kut-meadow", "basiv-kut-siege", "river-guns", "rynok-streets"];
    expect(all).toContain(nextField(all, "none")?.id);
  });
});
