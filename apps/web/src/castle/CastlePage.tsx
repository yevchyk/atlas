import type { CastleBuildingsView, CastleView, Creature, HeroView } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { HallHead } from "../battle3d/HallHead";
import { refreshWallet, useWallet } from "../economy/wallet";
import { hrefOf } from "../ui/GameNav";
import { Wallet } from "../ui/Resource";
import { CastleScreen } from "./CastleScreen";
import { CastleTabs } from "./CastleTabs";
import { factionName, PlaceCastle } from "./PlaceCastle";

const creatureFiles = import.meta.glob("../../../../content/creatures/*.json", {
  import: "default",
  eager: true,
}) as Record<string, Creature>;
export const creatureName = (id: string) => Object.values(creatureFiles).find((c) => c.id === id)?.name ?? id;

interface Loaded {
  castle: CastleView | null;
  view: CastleBuildingsView | null;
  receivedAt: number;
  heroes: HeroView[];
}

/** #/castle: the household of the player's castle, or placing one where they stand. */
export function CastlePage({ admin }: { admin: boolean }) {
  const balances = useWallet();
  const [data, setData] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const mine = await api<{ castle: CastleView | null; factions: string[] }>("/castle");
    const [view, heroes] = mine.castle
      ? await Promise.all([
          api<CastleBuildingsView>("/castle/buildings"),
          api<{ heroes: HeroView[] }>("/heroes").then((h) => h.heroes),
        ])
      : [null, []];
    setData({ castle: mine.castle, view, receivedAt: Date.now(), heroes });
    await refreshWallet();
  }, []);
  const reload = useCallback(() => {
    load().catch((error: Error) => setMessage(error.message));
  }, [load]);
  useEffect(reload, [reload]);

  // Reload when the next construction is due, so the new level shows without a click.
  useEffect(() => {
    if (!data?.view) return;
    const due = data.view.buildings
      .map((b) => (b.construction ? Date.parse(b.construction.finishesAt) - Date.parse(data.view?.now ?? "") : null))
      .filter((ms): ms is number => ms !== null && ms > 0);
    if (due.length === 0) return;
    const timer = setTimeout(() => load().catch(() => undefined), Math.min(...due) + 1000);
    return () => clearTimeout(timer);
  }, [data, load]);

  // Good news does not stay for ever.
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(timer);
  }, [message]);

  const run = async (action: () => Promise<unknown>, done?: (result: unknown) => string) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await action();
      if (done) setMessage(done(result));
      await load();
    } catch (error) {
      setMessage((error as Error).message);
    }
    setBusy(false);
  };
  const building = (id: string, what: "build" | "repair" | "cancel") => () =>
    api(`/castle/buildings/${id}/${what}`, { method: "POST" });

  return (
    <div className="fb fb-hall">
      <HallHead
        page="castle"
        admin={admin}
        heading="h1"
        wallet={<Wallet balances={balances} />}
        onPage={(to) => {
          window.location.hash = hrefOf[to];
        }}
        onMap={() => {
          window.location.hash = hrefOf.map;
        }}
      />
      <div className="fb-hall-body">
        {!data && <p role="status">{message ?? "Заходимо у двір…"}</p>}
        {data && !data.castle && <PlaceCastle onPlaced={reload} />}
        {data?.castle && data.view && (
          <>
            <CastleTabs at="household" />
            <CastleScreen
              castle={data.castle}
              factionName={factionName(data.castle.faction)}
              view={data.view}
              receivedAt={data.receivedAt}
              heroes={data.heroes}
              creatureName={creatureName}
              balances={balances}
              busy={busy}
              message={message}
              onBuild={(id) => run(building(id, "build"))}
              onRepair={(id) => run(building(id, "repair"), () => "Відремонтовано.")}
              onCancel={(id) => run(building(id, "cancel"), () => "Скасовано, частину ресурсів повернуто.")}
              onRecruit={(creature) =>
                run(
                  () => api("/castle/recruit", { method: "POST", body: { creature } }),
                  () => `Найнято: ${creatureName(creature)}.`,
                )
              }
              onCollect={() =>
                run(
                  () => api<{ collected: Record<string, number> }>("/castle/collect", { method: "POST" }),
                  (result) => `Забрано: ${(result as { collected: { gold?: number } }).collected.gold ?? 0} золота.`,
                )
              }
              onTrade={(trade) =>
                run(
                  () => api("/castle/market", { method: "POST", body: { ...trade, requestId: crypto.randomUUID() } }),
                  () => "Обміняно.",
                )
              }
            />
          </>
        )}
      </div>
    </div>
  );
}
