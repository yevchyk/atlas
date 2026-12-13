import { type FormEvent, useEffect, useState } from "react";
import { ApiError, api } from "../api";
import type { Player, SessionState } from "./session";

interface Props {
  state: SessionState;
  onChange: (state: SessionState) => void;
}

export function AuthPanel({ state, onChange }: Props) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [inviteCode, setInviteCode] = useState(() => new URLSearchParams(window.location.search).get("invite") ?? "");
  const [inviteOnly, setInviteOnly] = useState(false);

  useEffect(() => {
    api<{ inviteOnly: boolean }>("/auth/config")
      .then((config) => setInviteOnly(config.inviteOnly))
      .catch(() => undefined);
  }, []);

  if (state.status === "loading") return <p className="muted">Перевіряю сесію…</p>;

  if (state.status === "player") {
    const logout = async () => {
      await api("/auth/logout", { method: "POST" });
      onChange({ status: "guest" });
    };
    return (
      <p>
        Ти граєш як <strong>{state.player.name}</strong>
        {state.player.role !== "player" && (
          <span className="muted"> ({state.player.role === "admin" ? "адмін" : "модератор"})</span>
        )}
        .{" "}
        <button type="button" onClick={logout}>
          Вийти
        </button>
      </p>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    try {
      const body =
        mode === "register"
          ? { email, password, name, inviteCode: inviteCode.trim() || undefined }
          : { email, password };
      const { player } = await api<{ player: Player }>(`/auth/${mode}`, { method: "POST", body });
      onChange({ status: "player", player });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Сервер недоступний.");
    }
  };

  const devLogin = async () => {
    const { player } = await api<{ player: Player }>("/auth/dev-login", { method: "POST" });
    onChange({ status: "player", player });
  };

  return (
    <form className="auth" onSubmit={submit}>
      <p>
        <button type="button" disabled={mode === "login"} onClick={() => setMode("login")}>
          Вхід
        </button>{" "}
        <button type="button" disabled={mode === "register"} onClick={() => setMode("register")}>
          Реєстрація
        </button>
      </p>
      {mode === "register" && inviteOnly && (
        <label>
          Код запрошення{" "}
          <input
            value={inviteCode}
            onChange={(event) => setInviteCode(event.target.value)}
            required
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="ABCD-EFGH"
          />
        </label>
      )}
      {mode === "register" && (
        <label>
          Ім'я в грі <input value={name} onChange={(event) => setName(event.target.value)} required maxLength={40} />
        </label>
      )}
      <label>
        Email <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
      </label>
      <label>
        Пароль{" "}
        <input
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          minLength={mode === "register" ? 8 : 1}
        />
      </label>
      <p>
        <button type="submit">{mode === "register" ? "Створити акаунт" : "Увійти"}</button>
        {import.meta.env.DEV && (
          <>
            {" "}
            <button type="button" onClick={devLogin}>
              Увійти як тестовий гравець (розробка)
            </button>
          </>
        )}
      </p>
      {error && <p className="error">{error}</p>}
    </form>
  );
}
