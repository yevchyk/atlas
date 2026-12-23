import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "../api";

export interface Player {
  id: string;
  name: string;
  email: string | null;
  role: "player" | "moderator" | "admin";
}

export type SessionState = { status: "loading" } | { status: "guest" } | { status: "player"; player: Player };

export function useSession() {
  const [state, setState] = useState<SessionState>({ status: "loading" });

  const refresh = useCallback(async () => {
    try {
      const { player } = await api<{ player: Player }>("/me");
      setState({ status: "player", player });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setState({ status: "guest" });
      else setState({ status: "guest" });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { state, setState, refresh };
}
