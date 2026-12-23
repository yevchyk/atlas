import { type FormEvent, useState } from "react";
import { ApiError, api } from "../api";
import cover from "../battle3d/art/cards-large/kharakternyk.webp?url";
import { LivingPicture } from "../battle3d/living/LivingPicture";
import type { Player, SessionState } from "./session";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./welcome.css";

/** The first screen: who we are and the way in. */
export function Welcome({ onEnter }: { onEnter: (state: SessionState) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const joining = mode === "register";

  const enter = async (path: string, body?: unknown) => {
    setError("");
    setBusy(true);
    try {
      const { player } = await api<{ player: Player }>(path, { method: "POST", ...(body ? { body } : {}) });
      onEnter({ status: "player", player });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Сервер недоступний.");
      setBusy(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void enter(`/auth/${mode}`, joining ? { email, password, name } : { email, password });
  };

  return (
    <main className="fb wl">
      <div className="wl-art">
        <LivingPicture id="kharakternyk" url={cover} />
      </div>
      <div className="wl-in">
        <h1>Атлас</h1>
        <p>Твоє місто стало полем бою. Виходь на вулицю, збирай військо й тримай свій замок.</p>
        <form onSubmit={submit}>
          {joining && (
            <label>
              Ім'я в грі
              <input
                value={name}
                autoComplete="nickname"
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={40}
              />
            </label>
          )}
          <label>
            Пошта
            <input
              type="email"
              value={email}
              autoComplete="email"
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label>
            Пароль
            <input
              type="password"
              value={password}
              autoComplete={joining ? "new-password" : "current-password"}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={joining ? 8 : 1}
            />
          </label>
          {error && (
            <p className="fb-trouble" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="fb-main" disabled={busy}>
            {joining ? "Створити гравця" : "Увійти"}
          </button>
          <button type="button" className="fb-quiet" onClick={() => setMode(joining ? "login" : "register")}>
            {joining ? "Я вже граю" : "Я тут уперше"}
          </button>
          {import.meta.env.DEV && (
            <button type="button" className="fb-quiet" disabled={busy} onClick={() => enter("/auth/dev-login")}>
              Увійти як тестовий гравець (розробка)
            </button>
          )}
        </form>
        <small>
          <a href="#/credits">Автори</a>
          {import.meta.env.DEV && (
            <>
              {" · "}
              <a href="#/lab">Лабораторія</a>
            </>
          )}
        </small>
      </div>
    </main>
  );
}
