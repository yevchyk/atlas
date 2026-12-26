import { lazy, Suspense, useEffect, useState } from "react";
import { useSession } from "./auth/session";
import { Welcome } from "./auth/Welcome";
import { CastlePage } from "./castle/CastlePage";
import { CreditsPage } from "./credits/CreditsPage";
import { startReports } from "./location/report";
import { countSteps } from "./location/walked";
import { HomeMap } from "./map/HomeMap";
import { ReportsPage } from "./ui/ReportsPage";
import { Splash } from "./ui/Splash";

/** The big battles bring a 3D engine with them: loaded only when somebody goes there. */
const OnlineHall = lazy(() => import("./battle3d/online/OnlineHall").then((m) => ({ default: m.OnlineHall })));

/** Somebody's yard is the same town in 3D: it comes with the engine too. */
const VisitPage = lazy(() => import("./castle/VisitPage").then((m) => ({ default: m.VisitPage })));

/** The Lab is not a part of the game that players get: it stays out of their download. */
const LabPage = import.meta.env.DEV ? lazy(() => import("./lab/LabPage").then((m) => ({ default: m.LabPage }))) : null;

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
  const signedIn = session.state.status === "player";
  const inLab = path.startsWith("/lab");
  // The Lab has its own ways to move the player about.
  useEffect(() => {
    if (!signedIn || inLab) return;
    const stops = [startReports(), countSteps()];
    return () => {
      for (const stop of stops) stop();
    };
  }, [signedIn, inLab]);

  if (path === "/credits") return <CreditsPage />;
  if (path === "/castle" && session.state.status === "player") {
    return <CastlePage admin={session.state.player.role === "admin"} owner={session.state.player.name} />;
  }

  if (path.startsWith("/castle/guest/") && session.state.status === "player") {
    const id = path.split("/")[3] ?? "";
    return (
      <Suspense fallback={<Splash text="Стукаємо у браму…" />}>
        <VisitPage key={id} id={id} />
      </Suspense>
    );
  }

  if (path === "/reports" && session.state.status === "player" && session.state.player.role === "admin") {
    return <ReportsPage />;
  }

  if (path.startsWith("/battles") && session.state.status === "player") {
    // #/battles/<battle>, #/battles/lair/<lair>, #/battles/castle/<castle>, #/battles/duel/<castle>, #/battles/guard/<sight>, #/battles/first, #/battles/night, or a page: army (army/buildings, army/beasts), fort, forge
    const [, , what, which] = path.split("/");
    const page = halls[what ?? ""];
    const special = ["lair", "castle", "duel", "guard", "first", "night"].includes(what ?? "");
    return (
      <Suspense fallback={<Splash text="Військо збирається…" />}>
        <OnlineHall
          admin={session.state.player.role === "admin"}
          key={page ? "hall" : path}
          page={page}
          tab={page ? which : undefined}
          open={page || special ? undefined : what}
          lair={what === "lair" && which ? decodeURIComponent(which) : undefined}
          castle={what === "castle" ? which : undefined}
          duel={what === "duel" ? which : undefined}
          sight={what === "guard" && which ? decodeURIComponent(which) : undefined}
          first={what === "first"}
          night={what === "night"}
        />
      </Suspense>
    );
  }

  if (path.startsWith("/lab")) {
    if (!LabPage) return <p className="page">Лабораторія доступна лише в режимі розробки.</p>;
    const moduleId = path.split("/")[2];
    return (
      <Suspense fallback={<Splash text="Лабораторія" />}>
        <LabPage moduleId={moduleId} />
      </Suspense>
    );
  }

  if (session.state.status === "loading") return <Splash text="Атлас" />;
  if (session.state.status === "offline") {
    return (
      <Splash text="Немає зв'язку з сервером" about="Перевір інтернет. Гра відкриється сама, щойно він з'явиться." />
    );
  }
  if (session.state.status === "guest") return <Welcome onEnter={session.setState} />;
  return (
    <HomeMap
      player={session.state.player}
      onLeave={() => session.setState({ status: "guest" })}
      onPlayer={(player) => session.setState({ status: "player", player })}
    />
  );
}
