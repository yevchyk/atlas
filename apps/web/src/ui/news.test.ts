import { afterEach, describe, expect, it, vi } from "vitest";
import { listen, next, now, tell } from "./news";

describe("good news", () => {
  afterEach(() => {
    while (now()) next();
  });

  it("is said one after another", () => {
    tell({ sign: null, say: "Печатка" });
    tell({ sign: null, say: "Рівень 4" });
    expect(now()?.say).toBe("Печатка");
    next();
    expect(now()?.say).toBe("Рівень 4");
    next();
    expect(now()).toBeNull();
  });

  it("is not said twice under one name", () => {
    tell({ id: "level.4", sign: null, say: "Рівень 4" });
    next();
    tell({ id: "level.4", sign: null, say: "Рівень 4" });
    expect(now()).toBeNull();
  });

  it("wakes whoever listens", () => {
    const heard = vi.fn();
    const stop = listen(heard);
    tell({ sign: null, say: "Нагорода" });
    stop();
    next();
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
