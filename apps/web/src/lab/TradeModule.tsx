import type { Balances, ResourceId, TradeView, WalletChanges } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "../api";
import { useSession } from "../auth/session";
import { WalletBar } from "../economy/WalletBar";
import { refreshWallet, resources } from "../economy/wallet";

const resourceName = (id: string) => resources.find((r) => r.id === id)?.name ?? id;
const describe = (side: WalletChanges) =>
  Object.entries(side)
    .map(([r, v]) => `${resourceName(r)} ${v}`)
    .join(", ") || "нічого";
const statusNames: Record<TradeView["status"], string> = {
  pending: "чекає",
  accepted: "відбулася",
  declined: "відхилена",
  cancelled: "скасована",
  expired: "прострочена",
};

function SidePicker({
  label,
  resource,
  amount,
  onResource,
  onAmount,
}: {
  label: string;
  resource: ResourceId;
  amount: number;
  onResource: (r: ResourceId) => void;
  onAmount: (n: number) => void;
}) {
  return (
    <span>
      {label}{" "}
      <input
        type="number"
        min={0}
        value={amount}
        onChange={(e) => onAmount(Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
        style={{ width: 80 }}
      />{" "}
      <select value={resource} onChange={(e) => onResource(e.target.value as ResourceId)}>
        {resources.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
    </span>
  );
}

export function TradeModule() {
  const session = useSession();
  const loggedIn = session.state.status === "player";
  const [trader, setTrader] = useState<{ id: string; balances: Balances } | null>(null);
  const [trades, setTrades] = useState<TradeView[]>([]);
  const [give, setGive] = useState<{ resource: ResourceId; amount: number }>({ resource: "gold", amount: 100 });
  const [want, setWant] = useState<{ resource: ResourceId; amount: number }>({ resource: "wood", amount: 5 });
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const t = await api<{ trader: { id: string }; balances: Balances }>("/dev/trader", { method: "POST" });
    setTrader({ id: t.trader.id, balances: t.balances });
    setTrades((await api<{ trades: TradeView[] }>("/trades")).trades);
    await refreshWallet();
  }, []);

  useEffect(() => {
    if (loggedIn) load().catch((e: Error) => setMessage(e.message));
  }, [loggedIn, load]);

  const run = async (action: () => Promise<unknown>, done: string) => {
    setMessage(null);
    try {
      await action();
      setMessage(done);
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : String(error));
    }
    await load().catch(() => undefined);
  };

  if (!loggedIn) {
    return (
      <div>
        <p className="muted">
          Обмін — між двома гравцями. Увійди як тестовий гравець; другим буде «Мандрівний торговець».
        </p>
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

  const offer = () => {
    const body = {
      to: trader?.id,
      give: give.amount > 0 ? { [give.resource]: give.amount } : {},
      want: want.amount > 0 ? { [want.resource]: want.amount } : {},
    };
    return run(() => api("/trades", { method: "POST", body }), "Пропозицію надіслано торговцю.");
  };

  return (
    <div>
      <p className="muted">
        Пропозиція нічого не рухає. Коли інший гравець приймає, обидва гаманці змінюються в одній транзакції бази: або
        все, або нічого, навіть якщо сервер впаде посередині. Ресурси не з'являються й не зникають.
      </p>
      <p>
        <strong>Ти:</strong>
      </p>
      <WalletBar />
      {trader && (
        <p>
          <strong>Торговець:</strong> {resources.map((r) => `${r.name} ${trader.balances[r.id]}`).join(" · ")}
        </p>
      )}
      <p>
        <SidePicker
          label="Даю"
          resource={give.resource}
          amount={give.amount}
          onResource={(resource) => setGive({ ...give, resource })}
          onAmount={(amount) => setGive({ ...give, amount })}
        />{" "}
        <SidePicker
          label="хочу"
          resource={want.resource}
          amount={want.amount}
          onResource={(resource) => setWant({ ...want, resource })}
          onAmount={(amount) => setWant({ ...want, amount })}
        />{" "}
        <button type="button" onClick={offer}>
          Запропонувати торговцю
        </button>
      </p>
      {message && <p className="notice">{message}</p>}
      <h2>Угоди</h2>
      {trades.length === 0 && <p className="muted">Поки немає.</p>}
      <ul>
        {trades.map((trade) => (
          <li key={trade.id}>
            {trade.from.name} → {trade.to.name}: дає {describe(trade.give)}, хоче {describe(trade.want)} —{" "}
            <strong>{statusNames[trade.status]}</strong>{" "}
            {trade.status === "pending" && trade.to.id === trader?.id && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    run(() => api(`/dev/trades/${trade.id}/accept-as-trader`, { method: "POST" }), "Торговець прийняв.")
                  }
                >
                  Торговець приймає
                </button>{" "}
                <button
                  type="button"
                  onClick={() => run(() => api(`/trades/${trade.id}/cancel`, { method: "POST" }), "Скасовано.")}
                >
                  Скасувати
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
