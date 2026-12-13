import { useEffect, useState } from "react";
import { AuthPanel } from "./auth/AuthPanel";
import { InvitesPanel } from "./auth/InvitesPanel";
import { useSession } from "./auth/session";
import { CastlePage } from "./castle/CastlePage";
import { CreditsPage } from "./credits/CreditsPage";
import { WalletBar } from "./economy/WalletBar";
import { FeedbackButton } from "./feedback/FeedbackForm";
import { LabPage } from "./lab/LabPage";
import { HomeMap } from "./map/HomeMap";
import { ModerationPage } from "./moderation/ModerationPage";
import { CreateCardPage } from "./ugc/CreateCardPage";
import { GalleryPage } from "./ugc/GalleryPage";
import { loadPlayerCreatures } from "./ugc/playerCreatures";
import { SeasonPage } from "./ugc/SeasonPage";

const readHashPath = () => window.location.hash.replace(/^#/, "") || "/";

/** Tiny hash router: #/ is the game, #/lab and #/lab/<module> are the dev Lab. */
function useHashPath(): string {
  const [path, setPath] = useState(readHashPath);
  useEffect(() => {
    const onChange = () => setPath(readHashPath());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return path;
}

export function App() {
  const path = useHashPath();
  const session = useSession();
  const signedIn = session.state.status === "player";
  // Cards approved while the page is open show up on the next screen change or when the tab comes back.
  useEffect(() => {
    if (signedIn && path) void loadPlayerCreatures();
  }, [signedIn, path]);
  useEffect(() => {
    if (!signedIn) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void loadPlayerCreatures();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [signedIn]);

  const feedback = session.state.status === "player" && <FeedbackButton />;

  if (path === "/credits") return <CreditsPage />;
  if (path === "/cards")
    return (
      <>
        <GalleryPage />
        {feedback}
      </>
    );
  if (path === "/vote")
    return (
      <>
        <SeasonPage />
        {feedback}
      </>
    );
  if (path === "/moderation") return <ModerationPage session={session.state} />;
  if (path === "/create")
    return (
      <>
        <CreateCardPage />
        {feedback}
      </>
    );
  if (path === "/castle")
    return (
      <>
        <CastlePage />
        {feedback}
      </>
    );

  if (path.startsWith("/lab")) {
    if (!import.meta.env.DEV) return <p className="page">Лабораторія доступна лише в режимі розробки.</p>;
    const moduleId = path.split("/")[2];
    return <LabPage moduleId={moduleId} />;
  }

  return (
    <main className="page">
      <h1>Atlas</h1>
      <p>Гра ще будується: поки що тут карта і вхід.</p>
      <AuthPanel state={session.state} onChange={session.setState} />
      {session.state.status === "player" && (
        <>
          {session.state.player.role === "admin" && <InvitesPanel />}
          <WalletBar />
          <p>
            <a href="#/castle">Мій замок →</a>
          </p>
          <p>
            <a href="#/create">Створити картку →</a> · <a href="#/cards">Картки гравців →</a> ·{" "}
            <a href="#/vote">Конкурс →</a>
          </p>
          {session.state.player.role !== "player" && (
            <p>
              <a href="#/moderation">Модерація →</a>
            </p>
          )}
          <HomeMap />
        </>
      )}
      <p>
        <a href="#/credits">Автори</a>
      </p>
      {import.meta.env.DEV && (
        <p>
          <a href="#/lab">Відкрити лабораторію →</a>
        </p>
      )}
      {feedback}
    </main>
  );
}
