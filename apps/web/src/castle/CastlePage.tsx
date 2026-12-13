import type { CastleBuildingsView, CastleView, Creature, Faction, HeroView, LatLng, ResourceId } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import factionsJson from "../../../../content/factions.json";
import { ApiError, api } from "../api";
import { useSession } from "../auth/session";
import { WalletBar } from "../economy/WalletBar";
import { refreshWallet } from "../economy/wallet";
import { getPosition } from "../location/store";
import { playerCreature, usePlayerCreaturesVersion } from "../ugc/playerCreatures";
import { CastleScreen } from "./CastleScreen";

const factions = factionsJson as Faction[];
export const factionName = (id: string) => factions.find((f) => f.id === id)?.name ?? id;

const creatureFiles = import.meta.glob("../../../../content/creatures/*.json", {
  import: "default",
  eager: true,
}) as Record<string, Creature>;
export const creatureName = (id: string) =>
  Object.values(creatureFiles).find((c) => c.id === id)?.name ?? playerCreature(id)?.name ?? id;

interface Loaded {
  castle: CastleView | null;
  factions: string[];
  view: CastleBuildingsView | null;
  receivedAt: number;
  heroes: HeroView[];
}

/** #/castle: the player's castle from the server, or placing one where they stand. */
export function CastlePage() {
  usePlayerCreaturesVersion(); // names of player cards that arrive after the first render
  const session = useSession();
  const loggedIn = session.state.status === "player";
  const [data, setData] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [faction, setFaction] = useState("grove-wardens");

  const load = useCallback(async () => {
    const mine = await api<{ castle: CastleView | null; factions: string[] }>("/castle");
    const [view, heroes] = mine.castle
      ? await Promise.all([
          api<CastleBuildingsView>("/castle/buildings"),
          api<{ heroes: HeroView[] }>("/heroes").then((h) => h.heroes),
        ])
      : [null, []];
    setData({ castle: mine.castle, factions: mine.factions, view, receivedAt: Date.now(), heroes });
    await refreshWallet();
  }, []);

  useEffect(() => {
    if (loggedIn) load().catch((error: Error) => setMessage(error.message));
  }, [loggedIn, load]);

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

  const run = (action: () => Promise<unknown>, done?: (result: unknown) => string) => {
    setBusy(true);
    setMessage(null);
    action()
      .then(async (result) => {
        if (done) setMessage(done(result));
        await load();
      })
      .catch((error: unknown) => setMessage(error instanceof ApiError ? error.message : String(error)))
      .finally(() => setBusy(false));
  };

  if (!loggedIn) {
    return (
      <main className="page">
        <p>
          <a href="#/">← Карта</a>
        </p>
        <p>Увійди, щоб побачити свій замок.</p>
      </main>
    );
  }

  return (
    <main className="page">
      <p>
        <a href="#/">← Карта</a>
      </p>
      <WalletBar />
      {!data && !message && <p className="muted">Завантажую замок…</p>}
      {data && !data.castle && (
        <PlaceCastle
          factions={data.factions}
          faction={faction}
          setFaction={setFaction}
          busy={busy}
          message={message}
          onPlace={(at) =>
            run(
              () => api("/castle", { method: "POST", body: { ...at, faction } }),
              () => "Замок закладено.",
            )
          }
        />
      )}
      {data?.castle && data.view && (
        <CastleScreen
          castle={data.castle}
          factionName={factionName(data.castle.faction)}
          view={data.view}
          receivedAt={data.receivedAt}
          heroes={data.heroes}
          creatureName={creatureName}
          busy={busy}
          message={message}
          onBuild={(id) => run(() => api(`/castle/buildings/${id}/build`, { method: "POST" }))}
          onRepair={(id) =>
            run(
              () => api(`/castle/buildings/${id}/repair`, { method: "POST" }),
              () => "Відремонтовано.",
            )
          }
          onCancel={(id) =>
            run(
              () => api(`/castle/buildings/${id}/cancel`, { method: "POST" }),
              () => "Будівництво скасовано, частину ресурсів повернуто.",
            )
          }
          onRecruit={(creature) =>
            run(
              () => api<{ card: { printNumber?: number } }>("/castle/recruit", { method: "POST", body: { creature } }),
              (result) => {
                const number = (result as { card?: { printNumber?: number } }).card?.printNumber;
                return `Найнято: ${creatureName(creature)}${number ? `, копія №${number}` : ""}.`;
              },
            )
          }
          onCollect={() =>
            run(
              () => api<{ collected: Record<string, number> }>("/castle/collect", { method: "POST" }),
              (result) => `Забрано: ${(result as { collected: { gold?: number } }).collected.gold ?? 0} золота.`,
            )
          }
          onTrade={(trade: { give: ResourceId; amount: number; take: ResourceId }) =>
            run(() => api("/castle/market", { method: "POST", body: { ...trade, requestId: crypto.randomUUID() } }))
          }
        />
      )}
      {message && !data?.castle && <p className="notice">{message}</p>}
    </main>
  );
}

function PlaceCastle(props: {
  factions: string[];
  faction: string;
  setFaction: (id: string) => void;
  busy: boolean;
  message: string | null;
  onPlace: (at: LatLng) => void;
}) {
  const here = getPosition();
  return (
    <section className="castle-panel">
      <div>
        <h1>Заклади замок</h1>
        <p>
          Замок стає там, де ти стоїш. Іншим гравцям він видний не на твоїй адресі, а в точці поблизу (у межах кількох
          сотень метрів). Переносити можна раз на 30 днів.
        </p>
        <div className="row">
          <label>
            Фракція{" "}
            <select value={props.faction} onChange={(event) => props.setFaction(event.target.value)}>
              {props.factions.map((id) => (
                <option key={id} value={id}>
                  {factionName(id)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="primary"
            disabled={props.busy || !here}
            onClick={() => here && props.onPlace(here)}
          >
            Закласти тут
          </button>
        </div>
        {!here && <p className="muted">Спершу дозволь доступ до місцезнаходження на карті.</p>}
      </div>
    </section>
  );
}
