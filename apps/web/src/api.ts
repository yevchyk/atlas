/** Calls the game server through the Vite proxy (/api → :3000). Cookies carry the session. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    /** The whole error body, for extra fields such as `problems` or `missing`. */
    public details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

let onSignedOut: (() => void) | null = null;
/** Called when the server says that the session is over in the middle of the game. */
export function setSignedOut(listener: () => void): void {
  onSignedOut = listener;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: init.method ?? "GET",
    credentials: "include",
    headers: init.body === undefined ? {} : { "content-type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!response.ok) {
    if (response.status === 401 && data.error === "unauthorized") onSignedOut?.();
    throw new ApiError(response.status, data.error ?? "error", data.message ?? response.statusText, data);
  }
  return data as T;
}
