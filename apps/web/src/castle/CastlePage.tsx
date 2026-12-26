import {
  type Army,
  type ArmyView,
  arrange,
  type CastleBuildingsView,
  type CastleView,
  type DecorView,
  type PlayerCard,
  type ResourceId,
} from "@atlas/shared";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { HallHead } from "../battle3d/HallHead";
import { Icon } from "../battle3d/icons";
import { server } from "../battle3d/online/api";
import { refreshWallet, useWallet } from "../economy/wallet";
import { claimDone } from "../map/claims";
import { getStamps } from "../map/landmarks";
import { useHour } from "../town3d/hour";
import { Alarm } from "../ui/Alarm";
import { placeOf } from "../ui/art";
import { hrefOf } from "../ui/GameNav";
import { tell } from "../ui/news";
import { troubleText } from "../ui/trouble";
import { Wallet } from "../ui/Wallet";
import { creatureName } from "./creatures";
import { inviteTo } from "./invite";
import { type Hired, NewHero } from "./NewHero";
import { PlaceCastle } from "./PlaceCastle";
import { beenTo, untold } from "./shelf";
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

/** What stands on the green. Stamps of sights live on this device, and the server is told only how many there are. */
async function myThings(): Promise<DecorView> {
  const view = await api<DecorView>("/castle/decor");
  const count = getStamps().length;
  return untold(view, count) ? api<DecorView>("/castle/stamps", { method: "PUT", body: { count } }) : view;
}

/** #/castle: the household of the player's castle, or placing one where they stand. */
export function CastlePage({ admin, owner }: { admin: boolean; owner: string }) {
  const balances = useWallet();
  const [data, setData] = useState<Loaded | null>(null);
  const [decor, setDecor] = useState<DecorView | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [hired, setHired] = useState<Hired | null>(null);
  const [words] = useState(() => beenTo(getStamps()));
  const [asList, setAsList] = useState(likesList);
  const [hour, setHour] = useHour();
  /** The town was opened for a flight round it, for so many times. */
  const [flights, setFlights] = useState(0);
  /** It has been built once already: it waits behind the list, nobody comes into it anew. */
  const [stands, setStands] = useState(false);
  /** The owner looks for another place for the castle. */
  const [moving, setMoving] = useState(false);
  const showList = (list: boolean) => {
    setAsList(list);
    try {
      localStorage.setItem(listKey, list ? "1" : "0");
    } catch {
      // A private window asks again the next time.
    }
  };

  const load = useCallback(async () => {
    await claimDone().then(
      (claimed) => {
        const sign = <img src={placeOf("chest") ?? ""} alt="" />;
        // Coins say what they are for.
        for (const { step, way } of claimed) {
          tell({ sign, say: step.told, about: `Перші кроки: ${way}`, gains: step.reward });
        }
      },
      () => undefined,
    );
    const mine = await api<{ castle: CastleView | null; factions: string[] }>("/castle");
    const [view, army, things] = mine.castle
      ? await Promise.all([
          api<CastleBuildingsView>("/castle/buildings"),
          server.army(),
          // The town stands without them too.
          myThings().catch(() => null),
        ])
      : [null, null, null];
    setDecor(things);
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
      run(async () => {
        const { card } = await api<{ card: PlayerCard }>("/castle/recruit", { method: "POST", body: { creature } });
        // Whoever is hired leads at once, as long as there is room for one more hero.
        const leads = await api("/heroes", { method: "POST", body: { cardId: card.id } }).then(
          () => true,
          () => false,
        );
        setHired({ card, leads });
      }),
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
  // The thing stands at once; if the server thinks otherwise, it says so.
  const put = (thing: string, place: number | null) => {
    if (!decor) return;
    setDecor({ ...decor, places: arrange(decor.places, decor.places.length, thing, place) });
    api<DecorView>("/castle/decor", { method: "PUT", body: { thing, place } }).then(setDecor, (error: unknown) => {
      setDecor(decor);
      setMessage(troubleText(error));
    });
  };
  const { castle, view, army } = data ?? {};
  const town = castle && view && army && (!asList || stands);
  const ledger = castle && view && army && asList && !moving ? { view, army } : null;
  const move = castle ? { from: Date.parse(castle.relocateAfter), go: () => setMoving(true) } : undefined;
  const opening = !data && !message && !asList;

  return (
    <div className="fb fb-hall">
      {hired && <NewHero {...hired} kind={creatureName(hired.card.creatureId)} onClose={() => setHired(null)} />}
      <HallHead
        page="castle"
        {...((town && !asList) || opening || moving ? { title: null } : {})}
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
      {opening && gate}
      {castle && moving ? (
        <PlaceCastle
          moving={castle}
          onClose={() => setMoving(false)}
          onPlaced={() => {
            tell({ sign: <img src={placeOf("castle") ?? ""} alt="" />, say: "Замок на новому місці" });
            load()
              .catch((error: unknown) => setMessage(troubleText(error)))
              .finally(() => setMoving(false));
          }}
        />
      ) : town ? (
        <Suspense fallback={gate}>
          <CastleTown
            key={flights}
            away={asList}
            name={castle.id}
            army={army}
            view={view}
            receivedAt={data?.receivedAt ?? 0}
            balances={balances}
            busy={busy}
            message={message}
            hour={hour}
            flight={flights > 0}
            {...doings}
            decor={decor}
            words={words}
            onPut={put}
            owner={owner}
            invitation={inviteTo(castle.id, window.location)}
            title={castle.name}
            move={move}
            // The new name appears over the town by itself: no words.
            onName={(name) => void run(() => api("/castle/name", { method: "PUT", body: { name } }))}
            onWalls={toWalls}
            onList={() => {
              setStands(true);
              showList(true);
            }}
            onFail={() => {
              setStands(false);
              setAsList(true);
            }}
          />
        </Suspense>
      ) : null}
      {(town && !ledger) || (castle && moving) || opening ? null : data && !castle ? (
        <PlaceCastle onPlaced={reload} />
      ) : (
        <div className="fb-hall-body">
          {!data && (message ? <Alarm text={message} onRetry={again} /> : <p role="status">Заходимо у двір…</p>)}
          {data && ledger && (
            <Suspense fallback={<p role="status">Заходимо у двір…</p>}>
              <Ledger
                {...ledger}
                move={move}
                receivedAt={data.receivedAt}
                balances={balances}
                busy={busy}
                message={message}
                hour={hour}
                onHour={setHour}
                onFlight={() => {
                  setFlights((n) => n + 1);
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
