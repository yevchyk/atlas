import { describe, expect, it } from "vitest";
import { short } from "./writing";

describe("a name on a board", () => {
  it("stays whole when there is room", () => {
    expect(short("Парк Шевченка")).toBe("Парк Шевченка");
  });

  it("loses its last words and not its last letters", () => {
    expect(short("Краєзнавчий музей Рівненської області")).toBe("Краєзнавчий музей…");
    expect(short("Музей «Давня аптека, 1609»")).toBe("Музей «Давня аптека…");
  });

  it("is cut anywhere when it is one long word", () => {
    expect(short("Науково-дослідницькийцентрміста")).toHaveLength(24);
  });
});
