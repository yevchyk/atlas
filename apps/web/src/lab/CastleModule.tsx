import type { CastleView, Faction, LatLng, PublicCastleView } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import factionsJson from "../../../../content/factions.json";
import { ApiError, api } from "../api";
import { useSession } from "../auth/session";
import { getPosition, simulateAt } from "../location/store";

const factions = factionsJson as Faction[];
const factionName = (id: string) => factions.find((f) => f.id === id)?.name ?? id;

/** Places in the Liechtenstein test extract to stand at. */
const spots: Record<string, LatLng> = {
  Шан: { lat: 47.1705, lng: 9.514 },
  Вадуц: { lat: 47.1393, lng: 9.5228 },
  Ешен: { lat: 47.2108, lng: 9.5205 },
  Трізен: { lat: 47.1076, lng: 9.5276 },
  "Колія (заборонено)": { lat: 47.178269, lng: 9.51796 },
};

/** Place a castle where the player stands, move it, see castles around at their public points. */
export function CastleModule() {
  const session = useSession();
  const loggedIn = session.state.status === "player";
  const [castle, setCastle] = useState<CastleView | null>(null);
  const [offered, setOffered] = useState<string[]>([]);
  const [faction, setFaction] = useState("grove-wardens");
  const [around, setAround] = useState<PublicCastleView[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [standing, setStanding] = useState<LatLng>(() => getPosition() ?? (spots.Шан as LatLng));

  const run = async (action: () => Promise<unknown>) => {
    setMessage(null);
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : String(error));
    }
  };

  const load = useCallback(async (at: LatLng) => {
    const mine = await api<{ castle: CastleView | null; factions: string[] }>("/castle");
    setCastle(mine.castle);
    setOffered(mine.factions);
    const near = await api<{ castles: PublicCastleView[] }>(`/castles?lat=${at.lat}&lng=${at.lng}&radius=3000`);
    setAround(near.castles);
  }, []);

  useEffect(() => {
    if (loggedIn) load(standing).catch((error: Error) => setMessage(error.message));
  }, [loggedIn, load, standing]);

  const standAt = (at: LatLng) =>
    run(async () => {
      simulateAt(at);
      await api("/location", { method: "POST", body: { ...at, source: "simulator" } });
      setStanding(at);
    });

  if (!loggedIn) {
    return (
      <div>
        <p className="muted">Замок належить гравцеві. Увійди як тестовий гравець.</p>
        {message && <p className="error">{message}</p>}
        <button
          type="button"
          onClick={() =>
            api("/auth/dev-login", { method: "POST" })
              .then(() => session.refresh())
              .catch((e: Error) => setMessage(`Не вдалося увійти: ${e.message}. Запусти pnpm dev.`))
          }
        >
          Увійти як тестовий гравець
        </button>
      </div>
    );
  }

  return (
    <div>
      <p className="muted">
        Один замок на гравця. Ставиш там, де стоїш. На карті його видно не на твоїй адресі, а в дозволеній точці більшої
        комірки (≈0,7 км²). Не в забороненій зоні, не ближче 400 м до іншого замку. Переносити — раз на 30 днів (час
        можна перемотати). Потрібен імпорт OSM Ліхтенштейну. Числа — <code>content/castle/rules.json</code>.
      </p>
      {message && <p className="notice">{message}</p>}
      <div className="row">
        <span>Стати в точці:</span>
        {Object.entries(spots).map(([name, at]) => (
          <button key={name} type="button" onClick={() => standAt(at)}>
            {name}
          </button>
        ))}
      </div>
      <p className="muted">
        Стоїш: {standing.lat.toFixed(4)}, {standing.lng.toFixed(4)}
      </p>

      <h3>Мій замок</h3>
      {castle ? (
        <>
          <p>
            <strong>{factionName(castle.faction)}</strong>. На карті: {castle.lat.toFixed(4)}, {castle.lng.toFixed(4)}.
            Закладено {new Date(castle.placedAt).toLocaleString("uk-UA")}; перенести можна після{" "}
            {new Date(castle.relocateAfter).toLocaleString("uk-UA")}.
          </p>
          <div className="row">
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  setCastle(
                    (await api<{ castle: CastleView }>("/castle/relocate", { method: "POST", body: standing })).castle,
                  );
                  await load(standing);
                })
              }
            >
              Перенести сюди
            </button>
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  await api("/dev/clock", { method: "POST", body: { offsetHours: 31 * 24 } });
                  setMessage("Ігровий час перемотано на 31 день уперед.");
                })
              }
            >
              Перемотати час на 31 день
            </button>
          </div>
        </>
      ) : (
        <div className="row">
          <label>
            Фракція{" "}
            <select value={faction} onChange={(event) => setFaction(event.target.value)}>
              {offered.map((id) => (
                <option key={id} value={id}>
                  {factionName(id)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() =>
              run(async () => {
                const body = { ...standing, faction };
                setCastle((await api<{ castle: CastleView }>("/castle", { method: "POST", body })).castle);
                await load(standing);
              })
            }
          >
            Закласти замок тут
          </button>
        </div>
      )}

      <h3>Замки поруч (3 км)</h3>
      {around.length === 0 ? (
        <p className="muted">Поруч замків немає.</p>
      ) : (
        <ul>
          {around.map((c) => (
            <li key={c.id}>
              {c.mine ? <strong>мій</strong> : c.ownerName} — {factionName(c.faction)}, {c.distance} м (точка{" "}
              {c.lat.toFixed(4)}, {c.lng.toFixed(4)})
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
