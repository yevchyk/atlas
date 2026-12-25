import type { Army, ArmyView, Balances, CastleBuildingsView, CastleView, PlayerCard, ResourceId } from "@atlas/shared";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { HallHead } from "../battle3d/HallHead";
import { Icon } from "../battle3d/icons";
import { server } from "../battle3d/online/api";
import { refreshWallet, useWallet } from "../economy/wallet";
import { claimDone } from "../map/claims";
import { useHour } from "../town3d/hour";
import { Alarm } from "../ui/Alarm";
import { placeOf } from "../ui/art";
import { hrefOf } from "../ui/GameNav";
import { Moment } from "../ui/Moment";
import { Price, Wallet } from "../ui/Resource";
import { troubleText } from "../ui/trouble";
import { WhenCalm } from "../ui/WhenCalm";
import { creatureName } from "./creatures";
import { PlaceCastle } from "./PlaceCastle";
import { TownWait } from "./TownWait";

/** The town brings the 3D engine with it: loaded only for those who look at it. */
const CastleTown = lazy(() => import("./HomeTown").then((m) => ({ default: m.HomeTown })));
const Ledger = lazy(() => import("./Ledger").then((m) => ({ default: m.Ledger })));

const listKey = "atlas.castle.list";
/** Some would rather read a list than fly over a town; the choice stays on the device. */
function likesList(): boolean {
  try {
    return localStorage.getItem(listKey) === "1";
  } catch {
    return false;
  }
}

interface Loaded {
  castle: CastleView | null;
  view: CastleBuildingsView | null;
  receivedAt: number;
  army: ArmyView | null;
}

/** The gate, while the town is on its way. */
const gate = (
  <section className="town">
    <TownWait share={0} />
  </section>
);

const toWalls = () => {
  window.location.hash = "#/battles/fort";
};

/** #/castle: the household of the player's castle, or placing one where they stand. */
export function CastlePage({ admin }: { admin: boolean }) {
  const balances = useWallet();
  const [data, setData] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [asList, setAsList] = useState(likesList);
  const [hour, setHour] = useHour();
  /** The town was opened for a flight round it. */
  const [flight, setFlight] = useState(false);
  const showList = (list: boolean) => {
    setAsList(list);
    try {
      localStorage.setItem(listKey, list ? "1" : "0");
    } catch {
      // A private window asks again the next time.
    }
  };

  /** What the first steps have paid on the way in. */
  const [paid, setPaid] = useState<Partial<Balances> | null>(null);
  /** A house rises or the eye flies over the town: a gift waits until it is over. */
  const [showing, setShowing] = useState(false);

  const load = useCallback(async () => {
    await claimDone().then(
      (got) => got && setPaid(got),
      () => undefined,
    );
    const mine = await api<{ castle: CastleView | null; factions: string[] }>("/castle");
    const [view, army] = mine.castle
      ? await Promise.all([api<CastleBuildingsView>("/castle/buildings"), server.army()])
      : [null, null];
    setData({ castle: mine.castle, view, receivedAt: Date.now(), army });
    await refreshWallet();
  }, []);
  const reload = useCallback(() => {
    load().catch((error: unknown) => setMessage(troubleText(error)));
  }, [load]);
  useEffect(reload, [reload]);
  const again = () => {
    setMessage(null);
    reload();
  };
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
    // A trouble at the door stays until the door opens.
    if (!message || !data) return;
    const timer = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(timer);
  }, [message, data]);

  const run = async (action: () => Promise<unknown>, done?: (result: unknown) => string) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await action();
      if (done) setMessage(done(result));
      await load();
    } catch (error) {
      setMessage(troubleText(error));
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
        async () => {
          const { card } = await api<{ card: PlayerCard }>("/castle/recruit", { method: "POST", body: { creature } });
          // Whoever is hired leads at once, as long as there is room for one more hero.
          return api("/heroes", { method: "POST", body: { cardId: card.id } }).then(
            () => true,
            () => false,
          );
        },
        (leads) =>
          leads
            ? `${creatureName(creature)} тепер твій герой і може вести битву.`
            : `Найнято: ${creatureName(creature)}. Героїв уже досить, змінити їх можна у «Війську».`,
      ),
    // The coins fly into the purse before everybody's eyes: no words.
    onCollect: () => run(() => api("/castle/collect", { method: "POST" })),
    onRaise: (id: string, level: number) => run(() => server.raise(id, level)),
    onTake: (id: string) =>
      run(
        () => server.take(id),
        (result) => {
          const { taken } = result as { taken: Army };
          return `До війська стало: ${Object.values(taken).reduce((sum, n) => sum + n, 0)}`;
        },
      ),
    onTrade: (trade: { give: ResourceId; amount: number; take: ResourceId }) =>
      run(
        () => api("/castle/market", { method: "POST", body: { ...trade, requestId: crypto.randomUUID() } }),
        () => "Обміняно.",
      ),
  };
  const { castle, view, army } = data ?? {};
  const town = castle && view && army && !asList;
  const ledger = castle && view && army && asList ? { castle, view, army } : null;
  const opening = !data && !message && !asList;

  return (
    <div className="fb fb-hall">
      <HallHead
        page="castle"
        {...(town || opening ? { title: null } : {})}
        quiet={ledger !== null}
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
      {paid && !showing && (
        <WhenCalm>
          <Moment
            over="За перші кроки"
            title="Тобі нагорода"
            art={<img src={placeOf("chest") ?? ""} alt="" />}
            onClose={() => setPaid(null)}
          >
            <p>
              <Price of={paid} />
            </p>
          </Moment>
        </WhenCalm>
      )}
      {opening && gate}
      {town ? (
        <Suspense fallback={gate}>
          <CastleTown
            name={castle.id}
            army={army}
            view={view}
            receivedAt={data?.receivedAt ?? 0}
            balances={balances}
            busy={busy}
            message={message}
            hour={hour}
            flight={flight}
            {...doings}
            onWalls={toWalls}
            onList={() => {
              setFlight(false);
              showList(true);
            }}
            onFail={() => setAsList(true)}
            onShow={setShowing}
          />
        </Suspense>
      ) : opening ? null : (
        <div className="fb-hall-body">
          {!data && (message ? <Alarm text={message} onRetry={again} /> : <p role="status">Заходимо у двір…</p>)}
          {data && !castle && <PlaceCastle onPlaced={reload} />}
          {data && ledger && (
            <Suspense fallback={<p role="status">Заходимо у двір…</p>}>
              <Ledger
                {...ledger}
                receivedAt={data.receivedAt}
                balances={balances}
                busy={busy}
                message={message}
                hour={hour}
                onHour={setHour}
                onFlight={() => {
                  setFlight(true);
                  showList(false);
                }}
                {...doings}
              />
            </Suspense>
          )}
        </div>
      )}
      {ledger && (
        <footer className="yl-keys">
          <button type="button" className="fb-quiet" onClick={toWalls}>
            <Icon name="gate" size={28} />
            Мури
          </button>
          <button type="button" className="fb-quiet" onClick={() => showList(false)}>
            <Icon name="house" size={26} />
            Місто
          </button>
        </footer>
      )}
    </div>
  );
}
