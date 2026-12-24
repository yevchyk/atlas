import type { Army, ArmyView, CastleBuildingsView, CastleView, Creature, HeroView, ResourceId } from "@atlas/shared";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { HallHead } from "../battle3d/HallHead";
import { Icon } from "../battle3d/icons";
import { server } from "../battle3d/online/api";
import { refreshWallet, useWallet } from "../economy/wallet";
import { hrefOf } from "../ui/GameNav";
import { Wallet } from "../ui/Resource";
import { CastleScreen } from "./CastleScreen";
import { CastleTabs } from "./CastleTabs";
import { factionName, PlaceCastle } from "./PlaceCastle";

/** The town brings the 3D engine with it: loaded only for those who look at it. */
const CastleTown = lazy(() => import("./HomeTown").then((m) => ({ default: m.HomeTown })));

const listKey = "atlas.castle.list";
/** Some would rather read a list than fly over a town; the choice stays on the device. */
function likesList(): boolean {
  try {
    return localStorage.getItem(listKey) === "1";
  } catch {
    return false;
  }
}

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
  army: ArmyView | null;
}

/** #/castle: the household of the player's castle, or placing one where they stand. */
export function CastlePage({ admin }: { admin: boolean }) {
  const balances = useWallet();
  const [data, setData] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [asList, setAsList] = useState(likesList);
  const showList = (list: boolean) => {
    setAsList(list);
    try {
      localStorage.setItem(listKey, list ? "1" : "0");
    } catch {
      // A private window asks again the next time.
    }
  };

  const load = useCallback(async () => {
    const mine = await api<{ castle: CastleView | null; factions: string[] }>("/castle");
    const [view, heroes, army] = mine.castle
      ? await Promise.all([
          api<CastleBuildingsView>("/castle/buildings"),
          api<{ heroes: HeroView[] }>("/heroes").then((h) => h.heroes),
          server.army(),
        ])
      : [null, [], null];
    setData({ castle: mine.castle, view, receivedAt: Date.now(), heroes, army });
    await refreshWallet();
  }, []);
  const reload = useCallback(() => {
    load().catch((error: Error) => setMessage(error.message));
  }, [load]);
  useEffect(reload, [reload]);
  // Fighters gather and gold comes in while the page is open.
  useEffect(() => {
    const timer = setInterval(() => !document.hidden && load().catch(() => undefined), 60_000);
    return () => clearInterval(timer);
  }, [load]);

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

  const doings = {
    onBuild: (id: string) => run(building(id, "build")),
    onRepair: (id: string) => run(building(id, "repair"), () => "Відремонтовано."),
    onCancel: (id: string) => run(building(id, "cancel"), () => "Скасовано, частину ресурсів повернуто."),
    onRecruit: (creature: string) =>
      run(
        () => api("/castle/recruit", { method: "POST", body: { creature } }),
        () => `Найнято: ${creatureName(creature)}.`,
      ),
    onCollect: () =>
      run(
        () => api<{ collected: Record<string, number> }>("/castle/collect", { method: "POST" }),
        (result) => `Забрано: ${(result as { collected: { gold?: number } }).collected.gold ?? 0} золота.`,
      ),
    onTrade: (trade: { give: ResourceId; amount: number; take: ResourceId }) =>
      run(
        () => api("/castle/market", { method: "POST", body: { ...trade, requestId: crypto.randomUUID() } }),
        () => "Обміняно.",
      ),
  };
  const { castle, view, army } = data ?? {};
  const town = castle && view && army && !asList;

  return (
    <div className="fb fb-hall">
      <HallHead
        page="castle"
        {...(town ? { title: null } : {})}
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
      {town ? (
        <Suspense fallback={<p role="status">Заходимо у місто…</p>}>
          <CastleTown
            name={castle.id}
            army={army}
            view={view}
            receivedAt={data?.receivedAt ?? 0}
            balances={balances}
            busy={busy}
            message={message}
            {...doings}
            onRaise={(id, level) => run(() => server.raise(id, level))}
            onTake={(id) =>
              run(
                () => server.take(id),
                (result) => {
                  const { taken } = result as { taken: Army };
                  return `До війська стало: ${Object.values(taken).reduce((sum, n) => sum + n, 0)}.`;
                },
              )
            }
            onWalls={() => {
              window.location.hash = "#/battles/fort";
            }}
            onList={() => showList(true)}
            onFail={() => setAsList(true)}
          />
        </Suspense>
      ) : (
        <div className="fb-hall-body">
          {!data && <p role="status">{message ?? "Заходимо у двір…"}</p>}
          {data && !castle && <PlaceCastle onPlaced={reload} />}
          {data && castle && view && (
            <>
              <CastleTabs at="household" />
              <button type="button" className="fb-quiet" onClick={() => showList(false)}>
                <Icon name="house" size={20} />
                Показати місто
              </button>
              <CastleScreen
                castle={castle}
                factionName={factionName(castle.faction)}
                view={view}
                receivedAt={data.receivedAt}
                heroes={data.heroes}
                creatureName={creatureName}
                balances={balances}
                busy={busy}
                message={message}
                {...doings}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
