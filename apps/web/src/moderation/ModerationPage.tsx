import type { SessionState } from "../auth/session";
import { serverModerationClient } from "./client";
import { ModerationScreen } from "./ModerationScreen";

export function ModerationPage({ session }: { session: SessionState }) {
  const allowed = session.status === "player" && session.player.role !== "player";
  return (
    <main className="page">
      <p>
        <a href="#/">← До гри</a>
      </p>
      <h1>Модерація</h1>
      {session.status === "loading" && <p className="muted">Перевіряю сесію…</p>}
      {session.status !== "loading" && !allowed && <p>Немає доступу: ця сторінка лише для модераторів.</p>}
      {allowed && <ModerationScreen client={serverModerationClient} />}
    </main>
  );
}
