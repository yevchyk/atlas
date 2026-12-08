import { useEffect, useState } from "react";
import { AuthPanel } from "./auth/AuthPanel";
import { useSession } from "./auth/session";
import { CreditsPage } from "./credits/CreditsPage";
import { LabPage } from "./lab/LabPage";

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

  if (path === "/credits") return <CreditsPage />;

  if (path.startsWith("/lab")) {
    if (!import.meta.env.DEV) return <p className="page">Лабораторія доступна лише в режимі розробки.</p>;
    const moduleId = path.split("/")[2];
    return <LabPage moduleId={moduleId} />;
  }

  return (
    <main className="page">
      <h1>Atlas</h1>
      <p>Гра ще будується. Карта з'явиться на етапі 1.</p>
      <AuthPanel state={session.state} onChange={session.setState} />
      <p>
        <a href="#/credits">Автори</a>
      </p>
      {import.meta.env.DEV && (
        <p>
          <a href="#/lab">Відкрити лабораторію →</a>
        </p>
      )}
    </main>
  );
}
