import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "./api";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api", () => {
  it("reads through the /api proxy with the session cookie and no body", async () => {
    fetchMock.mockResolvedValue(Response.json({ balances: { wood: 3 } }));
    await expect(api("/wallet")).resolves.toEqual({ balances: { wood: 3 } });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/wallet", {
      method: "GET",
      credentials: "include",
      headers: {},
      body: undefined,
    });
  });

  it("sends a body as JSON", async () => {
    fetchMock.mockResolvedValue(Response.json({}));
    await api("/trades", { method: "POST", body: { amount: 2 } });
    expect(fetchMock.mock.lastCall?.[1]).toMatchObject({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"amount":2}',
    });
  });

  it("turns a server error into an ApiError with its extra fields", async () => {
    const body = { error: "not-enough", message: "Бракує ресурсів", missing: { wood: 5 } };
    fetchMock.mockResolvedValue(Response.json(body, { status: 409 }));
    const error = await api("/castle/build").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: "not-enough", message: "Бракує ресурсів", details: body });
  });

  it("survives answers that are not JSON", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 502, statusText: "Bad Gateway" }));
    await expect(api("/wallet")).rejects.toMatchObject({ status: 502, code: "error", message: "Bad Gateway" });

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api("/logout", { method: "POST" })).resolves.toEqual({});
  });
});
