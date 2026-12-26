import {
  type BuildingStatus,
  type CastleView,
  type Faction,
  type LatLng,
  marketQuote,
  type PlayerCard,
  type PublicCastleView,
  type ResourceId,
  type SiegePreview,
  type SquadSlot,
  type WalletChanges,
} from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import factionsJson from "../../../../content/factions.json";
import { ApiError, api } from "../api";
import { useSession } from "../auth/session";
import { creatureName } from "../castle/creatures";
import { WalletBar } from "../economy/WalletBar";
import { refreshWallet, resources } from "../economy/wallet";
import { getPosition, simulateAt } from "../location/store";

const factions = factionsJson as Faction[];
const factionName = (id: string) => factions.find((f) => f.id === id)?.name ?? id;
const resourceName = (id: string) => resources.find((r) => r.id === id)?.name ?? id;
const costText = (cost: WalletChanges) =>
  Object.entries(cost)
    .filter(([, amount]) => amount)
    .map(([id, amount]) => `${resourceName(id)} ${amount}`)
    .join(", ") || "безкоштовно";
const problemText: Record<NonNullable<BuildingStatus["problem"]>, string> = {
  unknown_building: "недоступна",
  max_level: "найвищий рівень",
  requirements: "потрібні інші будівлі",
  busy: "будівельники зайняті",
  already_building: "будується",
};

interface CastleBuildings {
  now: string;
  buildings: BuildingStatus[];
  income: {
    stored: WalletChanges;
    ready: WalletChanges;
    perDay: WalletChanges;
    caps: WalletChanges;
    fullAt: string | null;
  };
  recruits: Array<{
    creature: string;
    name: string;
    rarity: string;
    available: number;
    perWeek: number;
    cap: number;
    cost: WalletChanges;
  }>;
  market: { rate: number; values: Partial<Record<ResourceId, number>> };
}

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
  const [buildings, setBuildings] = useState<CastleBuildings | null>(null);
  const [sieges, setSieges] = useState<Record<string, SiegePreview>>({});
  const [garrison, setGarrisonState] = useState<{ slots: SquadSlot[]; maxCards: number } | null>(null);
  const [cards, setCards] = useState<PlayerCard[]>([]);
  const [trade, setTrade] = useState<{ give: ResourceId; amount: number; take: ResourceId }>({
    give: "wood",
    amount: 10,
    take: "gold",
  });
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
    setBuildings(mine.castle ? await api<CastleBuildings>("/castle/buildings") : null);
    if (mine.castle) {
      const [g, c] = await Promise.all([
        api<{ slots: SquadSlot[]; maxCards: number }>("/castle/garrison"),
        api<{ cards: PlayerCard[] }>("/cards"),
      ]);
      setGarrisonState(g);
      setCards(c.cards);
    }
    await refreshWallet();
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
        комірки (≈0,7 км²). Не в забороненій зоні, не ближче 400 м до іншого замку. Перший переїзд вільний, далі раз на
        30 днів (час можна перемотати). Потрібен імпорт OSM Ліхтенштейну. Числа — <code>content/castle/rules.json</code>
        .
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

      {castle && buildings && (
        <>
          <h3>Дохід замку</h3>
          <WalletBar />
          <p>
            Чекає в сховищі: <strong>{costText(buildings.income.ready).replace("безкоштовно", "нічого")}</strong>. За
            добу: {costText(buildings.income.perDay)}. Сховище вміщає: {costText(buildings.income.caps)}.
            {buildings.income.fullAt && <> Заповниться {new Date(buildings.income.fullAt).toLocaleString("uk-UA")}.</>}{" "}
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  const result = await api<{ collected: WalletChanges }>("/castle/collect", { method: "POST" });
                  setMessage(`Забрано: ${costText(result.collected).replace("безкоштовно", "нічого")}.`);
                  await load(standing);
                })
              }
            >
              Забрати дохід
            </button>
          </p>
          <h3>Будівлі</h3>
          <p className="muted">Ігровий час: {new Date(buildings.now).toLocaleString("uk-UA")}.</p>
          <table className="buildings">
            <thead>
              <tr>
                <th>Будівля</th>
                <th>Рівень</th>
                <th>Далі</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {buildings.buildings.map((b) => (
                <tr key={b.id}>
                  <td>
                    <strong>{b.name}</strong>
                    <br />
                    <span className="muted">{b.description}</span>
                  </td>
                  <td>
                    {b.level} / {b.maxLevel}
                  </td>
                  <td>
                    {b.construction ? (
                      <>
                        будується рівень {b.construction.level} до{" "}
                        {new Date(b.construction.finishesAt).toLocaleString("uk-UA")}
                      </>
                    ) : b.next ? (
                      <>
                        рівень {b.next.level}: {costText(b.next.cost)}, {b.next.minutes} хв
                        {Object.keys(b.missing).length > 0 && (
                          <>
                            <br />
                            <span className="muted">
                              потрібно:{" "}
                              {Object.entries(b.missing)
                                .map(
                                  ([id, level]) =>
                                    `${buildings.buildings.find((x) => x.id === id)?.name ?? id} ${level}`,
                                )
                                .join(", ")}
                            </span>
                          </>
                        )}
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>
                    {b.construction ? (
                      <button
                        type="button"
                        onClick={() =>
                          run(async () => {
                            await api(`/castle/buildings/${b.id}/cancel`, { method: "POST" });
                            await load(standing);
                          })
                        }
                      >
                        Скасувати
                      </button>
                    ) : b.next ? (
                      <button
                        type="button"
                        disabled={b.problem !== null}
                        title={b.problem ? problemText[b.problem] : undefined}
                        onClick={() =>
                          run(async () => {
                            await api(`/castle/buildings/${b.id}/build`, { method: "POST" });
                            await load(standing);
                          })
                        }
                      >
                        {b.problem ? problemText[b.problem] : "Будувати"}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>Найм</h3>
          {buildings.recruits.length === 0 ? (
            <p className="muted">Найм відкривають житла: збудуй житло своєї фракції.</p>
          ) : (
            <ul>
              {buildings.recruits.map((offer) => (
                <li key={offer.creature}>
                  <strong>{offer.name}</strong> ({offer.rarity}) — готово {offer.available} з {offer.cap}, приріст{" "}
                  {offer.perWeek} на тиждень, ціна {costText(offer.cost)}{" "}
                  <button
                    type="button"
                    disabled={offer.available < 1}
                    onClick={() =>
                      run(async () => {
                        await api("/castle/recruit", { method: "POST", body: { creature: offer.creature } });
                        setMessage(`Найнято: ${offer.name}. Картка вже в колекції (лабораторія «Картки»).`);
                        await load(standing);
                      })
                    }
                  >
                    Найняти
                  </button>
                </li>
              ))}
            </ul>
          )}
          <h3>Ринок</h3>
          {buildings.market.rate <= 0 ? (
            <p className="muted">Обмін відкриває ринок: збудуй його.</p>
          ) : (
            <div className="row">
              <span>Курс {Math.round(buildings.market.rate * 100)}% вартості. Віддати</span>
              <input
                type="number"
                min={1}
                value={trade.amount}
                onChange={(event) => setTrade({ ...trade, amount: Math.max(1, Number(event.target.value) || 1) })}
                style={{ width: 90 }}
              />
              <select
                value={trade.give}
                onChange={(event) => setTrade({ ...trade, give: event.target.value as ResourceId })}
              >
                {resources.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <span>за</span>
              <select
                value={trade.take}
                onChange={(event) => setTrade({ ...trade, take: event.target.value as ResourceId })}
              >
                {resources.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <span>
                → отримаєш{" "}
                <strong>
                  {marketQuote(buildings.market.values, buildings.market.rate, trade.give, trade.amount, trade.take)}
                </strong>
              </span>
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    const result = await api<{ got: WalletChanges }>("/castle/market", {
                      method: "POST",
                      body: { ...trade, requestId: crypto.randomUUID() },
                    });
                    setMessage(`Отримано: ${costText(result.got)}.`);
                    await load(standing);
                  })
                }
              >
                Обміняти
              </button>
            </div>
          )}
          <div className="row">
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  await api("/dev/wallet/grant", {
                    method: "POST",
                    body: { changes: { gold: 10_000, wood: 100, ore: 100, gems: 5, crystal: 5, mercury: 5 } },
                  });
                  await load(standing);
                })
              }
            >
              Дати ресурсів (розробка)
            </button>
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  const clock = await api<{ offsetHours: number }>("/dev/clock");
                  await api("/dev/clock", { method: "POST", body: { offsetHours: clock.offsetHours + 1 } });
                  await load(standing);
                })
              }
            >
              Перемотати годину
            </button>
          </div>
        </>
      )}

      {castle && garrison && (
        <>
          <h3>Гарнізон</h3>
          <p className="muted">
            Картки, що обороняють замок, виходять із загону. Порожній гарнізон — обороняє ополчення (за рівнем ратуші).
          </p>
          <ul>
            {cards
              .filter((card) => !card.hero)
              .map((card) => {
                const inside = garrison.slots.some((slot) => slot.cardId === card.id);
                return (
                  <li key={card.id}>
                    {creatureName(card.creatureId)} ×{card.count} {card.kind === "temporary" ? "(тимч.)" : ""}{" "}
                    <button
                      type="button"
                      disabled={!inside && garrison.slots.length >= garrison.maxCards}
                      onClick={() =>
                        run(async () => {
                          const ids = inside
                            ? garrison.slots.filter((slot) => slot.cardId !== card.id).map((slot) => slot.cardId)
                            : [...garrison.slots.map((slot) => slot.cardId), card.id];
                          const places = (["front", "back"] as const).flatMap((row) =>
                            [0, 1, 2].map((slot) => ({ row, slot })),
                          );
                          const slots = ids.map((cardId, i) => ({
                            cardId,
                            ...(places[i] as { row: "front"; slot: number }),
                          }));
                          await api("/castle/garrison", { method: "PUT", body: { slots } });
                          await load(standing);
                        })
                      }
                    >
                      {inside ? "З гарнізону" : "У гарнізон"}
                    </button>
                  </li>
                );
              })}
          </ul>
        </>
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
              {!c.mine && (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={() =>
                      run(async () => {
                        const { siege } = await api<{ siege: SiegePreview }>(`/castles/${c.id}/siege`);
                        setSieges((all) => ({ ...all, [c.id]: siege }));
                      })
                    }
                  >
                    Облога?
                  </button>
                  {sieges[c.id] && (
                    <>
                      {" "}
                      Машини: {costText(sieges[c.id]?.cost ?? {})}
                      {sieges[c.id]?.distance !== null && `, до замку ${sieges[c.id]?.distance} м`}.{" "}
                      {(sieges[c.id]?.problems.length ?? 0) > 0 ? (
                        <span className="muted">Заважає: {sieges[c.id]?.problems.join(", ")}.</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            run(async () => {
                              const { battle } = await api<{ battle: { winner: string | null } }>(
                                `/castles/${c.id}/siege`,
                                { method: "POST", body: { quick: true } },
                              );
                              setMessage(
                                battle.winner === "a"
                                  ? "Облогу виграно (наслідки — у задачі C9)."
                                  : battle.winner === "draw"
                                    ? "Облога: нічия."
                                    : "Облогу програно.",
                              );
                              await load(standing);
                            })
                          }
                        >
                          Почати облогу (швидкий бій)
                        </button>
                      )}
                    </>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
