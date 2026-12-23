import { lazy, Suspense, useEffect, useState } from "react";
import { AuthPanel } from "./auth/AuthPanel";
import { useSession } from "./auth/session";
import { CastlePage } from "./castle/CastlePage";
import { CreditsPage } from "./credits/CreditsPage";
import { WalletBar } from "./economy/WalletBar";
import { LabPage } from "./lab/LabPage";
import { HomeMap } from "./map/HomeMap";

/** The big battles bring a 3D engine with them: loaded only when somebody goes there. */
const OnlineHall = lazy(() => import("./battle3d/online/OnlineHall").then((m) => ({ default: m.OnlineHall })));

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
  if (path === "/castle") return <CastlePage />;

  if (path.startsWith("/battles") && session.state.status === "player") {
    // #/battles/<battle>, #/battles/lair/<lair>, #/battles/castle/<castle> or #/battles/fort
    const [, , what, which] = path.split("/");
    return (
      <Suspense fallback={<p className="page">Військо збирається…</p>}>
        <OnlineHall
          admin={session.state.player.role === "admin"}
          key={path}
          open={["lair", "castle", "fort"].includes(what ?? "") ? undefined : what}
          lair={what === "lair" && which ? decodeURIComponent(which) : undefined}
          castle={what === "castle" ? which : undefined}
          fort={what === "fort"}
          onLeave={() => {
            window.location.hash = "#/";
          }}
        />
      </Suspense>
    );
  }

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
          <WalletBar />
          <p>
            <a href="#/battles">Великі битви →</a> · <a href="#/castle">Мій замок →</a>
          </p>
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
    </main>
  );
}
