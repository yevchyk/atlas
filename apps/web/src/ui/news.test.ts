import { afterEach, describe, expect, it, vi } from "vitest";
import { leave, listen, look, next, now, tell } from "./news";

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

  it("lets through what happens before the player's eyes, and then goes on with the rest", () => {
    tell({ sign: null, say: "Театр" });
    tell({ sign: null, say: "Ринок: збудовано", now: true });
    expect(now()?.say).toBe("Ринок: збудовано");
    next();
    expect(now()?.say).toBe("Театр");
    next();
    expect(now()).toBeNull();
  });

  it("counts on from page to page, and begins anew with the next strip", () => {
    tell({ sign: null, say: "Печатка" });
    tell({ sign: null, say: "Рівень 5" });
    look(700);
    expect(look(200)).toBe(900);
    next();
    expect(look()).toBe(0);
  });

  it("stays on the page where it can be opened, and goes once it has been noticed", () => {
    tell({ sign: null, say: "Гру збережено" });
    tell({ sign: null, say: "Театр", open: () => undefined });
    leave();
    expect(now()?.say).toBe("Гру збережено");
    look(1500);
    leave();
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
