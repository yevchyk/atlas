import { useState } from "react";
import { api } from "../api";
import { useSession } from "../auth/session";
import { HomeMap } from "../map/HomeMap";

/**
 * The player's view of the world: at most N nearest objects, fixed for a window.
 * Uses the real endpoint, so it needs a login: the dev login creates the test player.
 */
export function NearbyModule() {
  const session = useSession();
  const [error, setError] = useState<string | null>(null);
  const loggedIn = session.state.status === "player";

  const devLogin = () =>
    api<{ player: unknown }>("/auth/dev-login", { method: "POST" })
      .then(() => {
        setError(null);
        return session.refresh();
      })
      .catch((e: Error) => setError(`Не вдалося увійти: ${e.message}. Запусти pnpm dev.`));

  return (
    <div>
      <p className="muted">
        Що бачить гравець: не більше N найближчих об'єктів (зараз 12, <code>content/world/nearby.json</code>). Набір не
        змінюється кілька годин, щоб можна було спланувати маршрут, і перебудовується після далекої подорожі. Позиція —
        із <a href="#/lab/location">симулятора</a> (Шаан чи Вадуц, якщо імпортовано Ліхтенштейн). Порівняй з усіма
        об'єктами в модулі <a href="#/lab/world-objects">«Об'єкти світу»</a>.
      </p>
      {error && <p className="error">{error}</p>}
      {!loggedIn && (
        <button type="button" onClick={devLogin}>
          Увійти як тестовий гравець
        </button>
      )}
      {loggedIn && <HomeMap />}
    </div>
  );
}
