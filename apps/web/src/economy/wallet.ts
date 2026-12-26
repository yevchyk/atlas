import type { Balances, ResourceId } from "@atlas/shared";
import { useEffect, useState } from "react";
import resourcesJson from "../../../../content/resources.json";
import { api } from "../api";

export const resources = resourcesJson as Array<{
  id: ResourceId;
  name: string;
  tier: "base" | "rare";
  uses: string;
  found: string;
}>;

type Listener = (balances: Balances | null) => void;
let current: Balances | null = null;
const listeners = new Set<Listener>();

/** Reloads balances from the server and tells every component showing them. */
export async function refreshWallet(): Promise<Balances | null> {
  try {
    const { balances } = await api<{ balances: Balances }>("/wallet");
    current = balances;
  } catch {
    current = null;
  }
  for (const listener of listeners) listener(current);
  return current;
}

/** Balances of the logged-in player; null while unknown or logged out. */
export function useWallet(): Balances | null {
  const [balances, setBalances] = useState<Balances | null>(current);
  useEffect(() => {
    listeners.add(setBalances);
    void refreshWallet();
    return () => {
      listeners.delete(setBalances);
    };
  }, []);
  return balances;
}
