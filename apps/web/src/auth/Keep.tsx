import { type FormEvent, useState } from "react";
import { ApiError, api } from "../api";
import { Sheet } from "../ui/Sheet";
import type { Player } from "./session";
import "./welcome.css";

/** An email and a password for a game that began without them. `onLeave`: the player was about to go away. */
export function Keep(p: { onKept: (player: Player) => void; onLeave?: (() => void) | undefined; onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { player } = await api<{ player: Player }>("/auth/keep", { method: "POST", body: { email, password } });
      p.onKept(player);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Сервер недоступний.");
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={p.onLeave ? "Вийти без пошти?" : "Зберегти гру"}
      actions={
        <>
          <button type="submit" form="keep-form" className="fb-main wide" disabled={busy}>
            Зберегти
          </button>
          {p.onLeave && (
            <button type="button" className="fb-quiet" onClick={p.onLeave}>
              Вийти
            </button>
          )}
        </>
      }
      onClose={p.onClose}
    >
      <form id="keep-form" className="wl-form" onSubmit={submit}>
        <p>
          {p.onLeave
            ? "Повернутися буде нікуди: замок і військо лишаться без господаря. З поштою вони чекатимуть."
            : "Замок, військо й речі чекатимуть на будь-якому телефоні."}
        </p>
        <label>
          Пошта
          <input type="email" value={email} autoComplete="email" onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Пароль, від 8 знаків
          <input
            type="password"
            value={password}
            autoComplete="new-password"
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
          />
        </label>
        {error && (
          <p className="fb-trouble" role="alert">
            {error}
          </p>
        )}
      </form>
    </Sheet>
  );
}
