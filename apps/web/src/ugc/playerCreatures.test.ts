import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.fn();
vi.mock("../api", () => ({ api: (path: string) => api(path) }));

const { loadPlayerCreatures, playerCreature } = await import("./playerCreatures");

const creature = (id: string, name: string) => ({ id, name, status: "active" });

describe("player creatures cache", () => {
  afterEach(() => vi.useRealTimers());

  it("fetches again after a while, so a card approved while the page is open shows up", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    api.mockResolvedValueOnce({ creatures: [creature("ugc-a", "Перша")] });
    await loadPlayerCreatures();
    expect(playerCreature("ugc-a")?.name).toBe("Перша");

    // Right away: no new request.
    await loadPlayerCreatures();
    expect(api).toHaveBeenCalledTimes(1);

    vi.setSystemTime(1_000_000 + 60_000);
    api.mockResolvedValueOnce({ creatures: [creature("ugc-a", "Перша"), creature("ugc-b", "Нова")] });
    await loadPlayerCreatures();
    expect(api).toHaveBeenCalledTimes(2);
    expect(playerCreature("ugc-b")?.name).toBe("Нова");
  });

  it("keeps the list when a request fails and retries next time", async () => {
    api.mockRejectedValueOnce(new Error("offline"));
    await loadPlayerCreatures(true);
    expect(playerCreature("ugc-a")).toBeDefined();
    api.mockResolvedValueOnce({ creatures: [] });
    await loadPlayerCreatures(true);
    expect(playerCreature("ugc-a")).toBeUndefined();
  });
});
