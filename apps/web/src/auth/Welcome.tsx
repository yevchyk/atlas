import type { HostView } from "@atlas/shared";
import { type FormEvent, useEffect, useState } from "react";
import { ApiError, api } from "../api";
import { invitedTo, isInvited } from "../castle/invite";
import { sceneOf } from "../ui/art";
import { Sheet } from "../ui/Sheet";
import type { Player, SessionState } from "./session";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./welcome.css";

/** The first screen: who we are and the way in. A name is enough to play; the email comes when there is what to keep. */
export function Welcome({ onEnter }: { onEnter: (state: SessionState) => void }) {
  /** The door is a painting with two ways in; the form comes up when one is chosen. */
  const [mode, setMode] = useState<"login" | "guest" | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const joining = mode === "guest";
  /** A friend has sent them the way to a yard: the game can wait, the gate is open. */
  const invited = isInvited(window.location.hash);
  const [host, setHost] = useState<HostView | null>(null);
  useEffect(() => {
    const castle = invitedTo(window.location.hash);
    // While nobody answers, the gate is open all the same.
    if (castle) api<HostView>(`/castles/${castle}/host`).then(setHost, () => undefined);
  }, []);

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
    void enter(`/auth/${mode}`, joining ? { name } : { email, password });
  };

  const open = (to: "login" | "guest") => () => {
    setError("");
    setMode(to);
  };

  return (
    <main className="fb wl">
      <div className="wl-art">
        <img src={sceneOf("welcome") ?? ""} alt="" />
      </div>
      <div className="wl-in">
        <h1 className="ui-cast">Атлас</h1>
        <p>
          {invited
            ? `${host ? `${host.owner} кличе тебе в гості, у замок «${host.name}».` : "Тебе кличуть у гості."} Назвись, і хвіртка відчиниться.`
            : "На вулицях твого міста завелися чорти, відьми й велетні. Виходь, збирай військо й тримай свій замок."}
        </p>
        <button type="button" className="fb-main" onClick={open("guest")}>
          {invited ? "Зайти у двір" : "Почати гру"}
        </button>
        <button type="button" className="fb-quiet" onClick={open("login")}>
          Я вже граю
        </button>
        <small>
          <a href="#/credits">Автори</a>
          {import.meta.env.DEV && (
            <>
              <button type="button" disabled={busy} onClick={() => enter("/auth/dev-login")}>
                Тестовий гравець
              </button>
              <a href="#/lab">Лабораторія</a>
            </>
          )}
        </small>
      </div>
      {mode && (
        <Sheet
          title={joining ? "Як тебе кликати?" : "З поверненням"}
          actions={
            <button type="submit" form="wl-form" className="fb-main wide" disabled={busy}>
              {joining ? (invited ? "У двір" : "У гру") : "Увійти"}
            </button>
          }
          onClose={() => setMode(null)}
        >
          <form id="wl-form" className="wl-form" onSubmit={submit}>
            {joining ? (
              <>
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
                <p>Його бачитимуть сусіди на мапі. Пошта й пароль зараз не потрібні.</p>
              </>
            ) : (
              <>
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
                    autoComplete="current-password"
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                </label>
              </>
            )}
            {error && (
              <p className="fb-trouble" role="alert">
                {error}
              </p>
            )}
          </form>
        </Sheet>
      )}
    </main>
  );
}
