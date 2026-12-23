import { lazy, Suspense, useEffect, useState } from "react";
import { useSession } from "./auth/session";
import { Welcome } from "./auth/Welcome";
import { CastlePage } from "./castle/CastlePage";
import { CreditsPage } from "./credits/CreditsPage";
import { LabPage } from "./lab/LabPage";
import { HomeMap } from "./map/HomeMap";
import { Splash } from "./ui/Splash";

/** The big battles bring a 3D engine with them: loaded only when somebody goes there. */
const OnlineHall = lazy(() => import("./battle3d/online/OnlineHall").then((m) => ({ default: m.OnlineHall })));

/** Pages of the hall and the paths they live at; the rest of the paths are battles. */
const halls: Partial<Record<string, "battles" | "army" | "castle" | "forge">> = {
  "": "battles",
  army: "army",
  fort: "castle",
  forge: "forge",
};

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
  if (path === "/castle" && session.state.status === "player") {
    return <CastlePage admin={session.state.player.role === "admin"} />;
  }

  if (path.startsWith("/battles") && session.state.status === "player") {
    // #/battles/<battle>, #/battles/lair/<lair>, #/battles/castle/<castle>, #/battles/first, or a page: army, fort, forge
    const [, , what, which] = path.split("/");
    const page = halls[what ?? ""];
    const special = what === "lair" || what === "castle" || what === "first";
    return (
      <Suspense fallback={<Splash text="Військо збирається…" />}>
        <OnlineHall
          admin={session.state.player.role === "admin"}
          key={page ? "hall" : path}
          page={page}
          open={page || special ? undefined : what}
          lair={what === "lair" && which ? decodeURIComponent(which) : undefined}
          castle={what === "castle" ? which : undefined}
          first={what === "first"}
        />
      </Suspense>
    );
  }

  if (path.startsWith("/lab")) {
    if (!import.meta.env.DEV) return <p className="page">Лабораторія доступна лише в режимі розробки.</p>;
    const moduleId = path.split("/")[2];
    return <LabPage moduleId={moduleId} />;
  }

  if (session.state.status === "loading") return <Splash text="Атлас" />;
  if (session.state.status === "guest") return <Welcome onEnter={session.setState} />;
  return <HomeMap player={session.state.player} onLeave={() => session.setState({ status: "guest" })} />;
}
