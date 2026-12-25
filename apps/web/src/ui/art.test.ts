import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scenes } from "./art";

describe("the paintings of the pages", () => {
  it("are all there, and none of them lies about unused", () => {
    const files = readdirSync(new URL("./art/scenes", import.meta.url)).map((f) => f.replace(/\.webp$/, ""));
    expect(files.sort()).toEqual([...scenes]);
  });
});
