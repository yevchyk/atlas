import type { CollectResult, LatLng, OutpostSite, OutpostView, WalletChanges } from "@atlas/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "../api";
import { refreshWallet } from "../economy/wallet";
import { sound } from "../sound/player";

/** What came of the last action at a place: words, and the resources that came with it. */
export interface SpotNews {
  text: string;
  gain?: WalletChanges;
}

const none = "Немає зв'язку з сервером.";

/** The player's outposts, the place for one more under their feet, and chests. `moved` changes when it is time to look again. */
export function useSpots(position: LatLng | null, moved: number) {
  const [outposts, setOutposts] = useState<OutpostView[]>([]);
  const [site, setSite] = useState<OutpostSite | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [news, setNews] = useState<SpotNews | null>(null);
  const here = useRef(position);
  here.current = position;

  const look = useCallback(async () => {
    const at = here.current;
    const [mine, spot] = await Promise.allSettled([
      api<{ outposts: OutpostView[] }>("/outposts"),
      at
        ? api<{ site: OutpostSite }>(`/outposts/site?lat=${at.lat}&lng=${at.lng}`)
        : Promise.reject(new Error("no position")),
    ]);
    if (mine.status === "fulfilled") setOutposts(mine.value.outposts);
    if (spot.status === "fulfilled") setSite(spot.value.site);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `moved` is the reason to look again
  useEffect(() => {
    void look();
  }, [look, moved]);

  /** Does something at a place and tells how it went. True when it worked. */
  const act = async (work: () => Promise<SpotNews>): Promise<boolean> => {
    setBusy(true);
    try {
      setNews(await work());
      return true;
    } catch (error) {
      setNews({ text: error instanceof ApiError ? error.message : none });
      return false;
    } finally {
      void refreshWallet();
      await look();
      setBusy(false);
    }
  };
  const coins = () => sound.shake([15, 30, 15]);

  return {
    outposts,
    site,
    opened,
    busy,
    news,
    forget: () => setNews(null),
    place: () =>
      act(async () => {
        await api("/outposts", { method: "POST", body: { lat: here.current?.lat, lng: here.current?.lng } });
        sound.play("horn", { rate: 1.1, volume: 0.5 });
        return { text: "Аванпост стоїть. Повертайся по ресурси." };
      }),
    collect: (id: string) =>
      act(async () => {
        const { collected } = await api<CollectResult>(`/outposts/${id}/collect`, { method: "POST" });
        coins();
        return Object.keys(collected).length > 0
          ? { text: "Забрано:", gain: collected }
          : { text: "Поки нічого забирати." };
      }),
    remove: (id: string) =>
      act(async () => {
        await api(`/outposts/${id}`, { method: "DELETE" });
        return { text: "Аванпост розібрано." };
      }),
    open: (id: string) =>
      act(async () => {
        try {
          const { loot } = await api<{ loot: WalletChanges }>(`/world/chests/${encodeURIComponent(id)}/open`, {
            method: "POST",
          });
          coins();
          return { text: "У скрині:", gain: loot };
        } catch (error) {
          // Somebody else has it: it leaves the map too.
          if (!(error instanceof ApiError) || (error.code !== "already_open" && error.code !== "not_found"))
            throw error;
          return { text: error.message };
        }
      }).then((ok) => {
        if (ok) setOpened((all) => new Set(all).add(id));
        return ok;
      }),
  };
}
export type Spots = ReturnType<typeof useSpots>;
