import { useCallback, useEffect, useState } from "react";
import { ApiError, api, setSignedOut } from "../api";

export interface Player {
  id: string;
  name: string;
  email: string | null;
  role: "player" | "moderator" | "admin";
}

/** `offline`: the server has not answered, so nobody knows whether the player is still signed in. */
export type SessionState =
  | { status: "loading" }
  | { status: "offline" }
  | { status: "guest" }
  | { status: "player"; player: Player };

const RETRY_MS = 5_000;

let name: string | null = null;
/** The name of the one who plays, for what they sign. */
export const myName = (): string | null => name;

export function useSession() {
  const [state, setState] = useState<SessionState>({ status: "loading" });
  name = state.status === "player" ? state.player.name : null;

  const refresh = useCallback(async () => {
    try {
      const { player } = await api<{ player: Player }>("/me");
      setState({ status: "player", player });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setState({ status: "guest" });
      else setState((now) => (now.status === "player" ? now : { status: "offline" }));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => setSignedOut(() => setState({ status: "guest" })), []);

  // The way back from a tunnel or a restart of the server: the game opens by itself.
  useEffect(() => {
    if (state.status !== "offline") return;
    const timer = setInterval(() => void refresh(), RETRY_MS);
    return () => clearInterval(timer);
  }, [state.status, refresh]);

  return { state, setState, refresh };
}
