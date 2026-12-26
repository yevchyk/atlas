import {
  type CollectResult,
  distanceMeters,
  type HandfulResult,
  type LatLng,
  type OutpostSite,
  type OutpostView,
  type WalletChanges,
} from "@atlas/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "../api";
import { refreshWallet } from "../economy/wallet";
import { tellWhere } from "../location/report";
import { sound } from "../sound/player";
import { far } from "../ui/words";
import type { Trove } from "./Treasure";

/** What came of the last action at a place: words, and the resources that came with it. */
export interface SpotNews {
  text: string;
  gain?: WalletChanges;
}

const none = "Немає зв'язку з сервером.";

/**
 * The player's outposts, the place for one more under their feet, chests, and handfuls from mills and fairs. `moved`
 * changes when it is time to look again.
 */
export function useSpots(position: LatLng | null, moved: number) {
  const [outposts, setOutposts] = useState<OutpostView[]>([]);
  const [site, setSite] = useState<OutpostSite | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [emptied, setEmptied] = useState<ReadonlySet<string>>(new Set());
  /** The last handful of the day has been taken. */
  const [full, setFull] = useState(false);
  const [busy, setBusy] = useState(false);
  const [news, setNews] = useState<SpotNews | null>(null);
  /** What the chest just opened had in it: shown on the whole screen. */
  const [trove, setTrove] = useState<Trove | null>(null);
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
  const act = async (work: () => Promise<SpotNews | null>): Promise<boolean> => {
    setBusy(true);
    try {
      await tellWhere();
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
    emptied,
    full,
    busy,
    news,
    forget: () => setNews(null),
    trove,
    closeTrove: () => setTrove(null),
    /** The outpost that stands now, or null when it did not work. */
    place: async (): Promise<OutpostView | null> => {
      let stands = null as OutpostView | null;
      await act(async () => {
        const at = here.current;
        const { outpost } = await api<{ outpost: OutpostView }>("/outposts", {
          method: "POST",
          body: { lat: at?.lat, lng: at?.lng },
        });
        stands = outpost;
        sound.play("horn", { rate: 1.1, volume: 0.5 });
        const away = at ? distanceMeters(at, outpost) : 0;
        // It never stands where its owner stood: others see it on the map.
        return {
          text:
            away > 25 ? `Аванпост стоїть за ${far(away)} звідси, щоб ніхто не бачив твоєї дороги.` : "Аванпост стоїть.",
        };
      });
      return stands;
    },
    collect: (id: string) =>
      act(async () => {
        const { collected } = await api<CollectResult>(`/outposts/${id}/collect`, { method: "POST" });
        coins();
        return Object.keys(collected).length > 0
          ? { text: "Забрано:", gain: collected }
          : { text: "Поки нічого забирати." };
      }),
    take: (id: string) =>
      act(async () => {
        try {
          const { left } = await api<HandfulResult>(`/world/places/${encodeURIComponent(id)}/handful`, {
            method: "POST",
          });
          coins();
          sound.play("coins", { rate: 1.2, volume: 0.5 });
          setFull(left === 0);
          return left === 0 ? { text: "Торба повна. Завтра буде ще." } : null;
        } catch (error) {
          // There is nothing here for this hand any more: the goods leave the map all the same.
          const over = ["already_taken", "bag_full", "not_found"];
          if (!(error instanceof ApiError) || !over.includes(error.code)) throw error;
          setFull(error.code === "bag_full");
          return { text: error.message };
        }
      }).then((ok) => {
        if (ok) setEmptied((all) => new Set(all).add(id));
        return ok;
      }),
    remove: (id: string) =>
      act(async () => {
        await api(`/outposts/${id}`, { method: "DELETE" });
        return { text: "Аванпост розібрано." };
      }),
    open: (id: string) =>
      act(async () => {
        try {
          setTrove(await api<Trove>(`/world/chests/${encodeURIComponent(id)}/open`, { method: "POST" }));
          return null;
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
