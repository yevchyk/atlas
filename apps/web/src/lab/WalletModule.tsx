import type { LedgerEntry, ResourceId } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "../api";
import { useSession } from "../auth/session";
import { WalletBar } from "../economy/WalletBar";
import { refreshWallet, resources } from "../economy/wallet";

const resourceName = (id: string) => resources.find((r) => r.id === id)?.name ?? id;

export function WalletModule() {
  const session = useSession();
  const loggedIn = session.state.status === "player";
  const [resource, setResource] = useState<ResourceId>("gold");
  const [amount, setAmount] = useState(100);
  const [message, setMessage] = useState<string | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);

  const loadLedger = useCallback(() => {
    api<{ entries: LedgerEntry[] }>("/wallet/ledger?limit=20")
      .then((r) => setLedger(r.entries))
      .catch(() => setLedger([]));
  }, []);

  useEffect(() => {
    if (loggedIn) loadLedger();
  }, [loggedIn, loadLedger]);

  const change = async (sign: 1 | -1) => {
    setMessage(null);
    try {
      await api("/dev/wallet/grant", { method: "POST", body: { changes: { [resource]: sign * amount } } });
      setMessage(
        sign > 0 ? `Додано: ${resourceName(resource)} ${amount}.` : `Списано: ${resourceName(resource)} ${amount}.`,
      );
    } catch (error) {
      setMessage(
        error instanceof ApiError && error.code === "insufficient_resources"
          ? "Не вистачає — баланс не змінено, у журналі нічого."
          : String(error),
      );
    }
    await refreshWallet();
    loadLedger();
  };

  const devLogin = () =>
    api("/auth/dev-login", { method: "POST" })
      .then(() => session.refresh())
      .catch((e: Error) => setMessage(`Не вдалося увійти: ${e.message}. Запусти pnpm dev.`));

  if (!loggedIn) {
    return (
      <div>
        <p className="muted">Гаманець належить гравцеві. Увійди як тестовий гравець (або `pnpm seed rich-player`).</p>
        {message && <p className="error">{message}</p>}
        <button type="button" onClick={devLogin}>
          Увійти як тестовий гравець
        </button>
      </div>
    );
  }

  return (
    <div>
      <p className="muted">Кожна зміна — запис у журналі; баланс не буває від'ємним. Спробуй списати більше, ніж є.</p>
      <WalletBar />
      <p>
        <select value={resource} onChange={(e) => setResource(e.target.value as ResourceId)}>
          {resources.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>{" "}
        <input
          type="number"
          min={1}
          value={amount}
          onChange={(e) => setAmount(Math.max(1, Math.trunc(Number(e.target.value) || 1)))}
          style={{ width: 90 }}
        />{" "}
        <button type="button" onClick={() => change(1)}>
          Додати
        </button>{" "}
        <button type="button" onClick={() => change(-1)}>
          Списати
        </button>
      </p>
      {message && <p className="notice">{message}</p>}
      <h2>Журнал</h2>
      {ledger.length === 0 ? (
        <p className="muted">Порожньо.</p>
      ) : (
        <table className="ledger">
          <thead>
            <tr>
              <th>Коли</th>
              <th>Ресурс</th>
              <th>Зміна</th>
              <th>Стало</th>
              <th>Причина</th>
            </tr>
          </thead>
          <tbody>
            {ledger.map((entry) => (
              <tr key={entry.id}>
                <td>{new Date(entry.createdAt).toLocaleTimeString("uk-UA")}</td>
                <td>{resourceName(entry.resource)}</td>
                <td className={entry.delta < 0 ? "minus" : "plus"}>
                  {entry.delta > 0 ? `+${entry.delta}` : entry.delta}
                </td>
                <td>{entry.balanceAfter}</td>
                <td>
                  <code>{entry.reason}</code>
                  {entry.ref ? ` · ${entry.ref}` : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
