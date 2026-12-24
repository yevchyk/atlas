import type { LeaderView, OutpostSite, OutpostView, PlayerCard, StepsView, StepView } from "@atlas/shared";
import { useState } from "react";
import stepsJson from "../../../../content/steps.json";
import { LeadersView } from "../battle3d/online/Leaders";
import type { Around } from "../map/around";
import { placeName } from "../map/places";
import { Spot } from "../map/Spot";
import { Steps } from "../map/Steps";

const here = { lat: 49.8419, lng: 24.0316 };
const sources: OutpostSite["objects"] = [
  { id: "a", kind: "sawmill", level: 2, ...here, distance: 80 },
  { id: "b", kind: "fair", level: 1, ...here, distance: 210 },
];
const site: OutpostSite = {
  cell: "",
  rates: { wood: 4, gold: 40 },
  objects: sources,
  cost: { gold: 500, wood: 5 },
  count: 1,
  limit: 3,
  radiusMeters: 300,
  problem: null,
};
const outpost: OutpostView = {
  id: "own",
  cell: "",
  ...here,
  createdAt: "",
  ready: { gold: 420, wood: 31 },
  stored: { gold: 420.4, wood: 31.2 },
  rates: { gold: 40, wood: 4 },
  caps: {},
  fullAt: new Date(Date.now() + 30 * 3_600_000).toISOString(),
  objects: sources,
};
const item = (kind: Around["kind"], object: string, title = placeName(object)): Around => ({
  key: kind,
  kind,
  title,
  picture: { place: object },
  at: here,
  metres: kind === "site" ? 0 : 60,
  mark: "II",
  open: true,
  mine: kind === "outpost",
  href: null,
  band: null,
  spot: { id: kind === "outpost" ? "own" : "x-1", object, level: 2 },
});
const items = [
  item("site", "outpost", "Аванпост тут"),
  item("outpost", "outpost"),
  item("chest", "chest"),
  item("place", "ore-mine"),
];
const leaders: LeaderView[] = [
  {
    id: "captain",
    name: "Ярема Сивий",
    model: "kharakternyk",
    level: 3,
    gift: "char-fire",
    spells: ["fire-rain", "fog", "regrowth", "rally-call"],
    nextSpell: null,
    battleId: "b",
    outUntil: null,
  },
  {
    id: "h",
    name: "Моховий вартовий",
    model: "moss-sentinel",
    level: 1,
    gift: "moss-wall",
    spells: ["stone-skin", "thorn-wall", "rally-call"],
    nextSpell: { spell: "regrowth", level: 3 },
    battleId: null,
    outUntil: null,
  },
];
const card: PlayerCard = {
  id: "c",
  creatureId: "willow-healer",
  kind: "permanent",
  level: 2,
  xp: 0,
  count: 3,
  battleId: null,
  wounded: 0,
  healedAt: null,
  hero: false,
};
const none = () => undefined;

/** Parts of the map and the army on made-up data: first steps, panels of places, heroes. No server. */
export function BetaModule() {
  const [claimed, setClaimed] = useState<ReadonlySet<string>>(new Set(["nation"]));
  const steps = (stepsJson.steps as Array<Omit<StepView, "done" | "claimed">>).map((s, i) => ({
    ...s,
    done: i < 3,
    claimed: claimed.has(s.id),
  }));
  const view: StepsView = { steps, progress: { level: 2, xp: 130, from: 100, next: 300 } };
  return (
    <>
      <p>Перші кроки з нагородами, панелі місць на мапі й герої. Дані вигадані, кнопки нічого не змінюють.</p>
      <div className="fb lab-parts">
        <Steps
          view={view}
          busy={false}
          said={null}
          onClaim={(id) => setClaimed(new Set(claimed).add(id))}
          goalOf={() => null}
          onShow={() => undefined}
        />
        {items.map((a) => (
          <Spot
            key={a.key}
            item={a}
            position={here}
            outposts={[outpost]}
            site={site}
            busy={false}
            onPlace={none}
            onCollect={none}
            onRemove={none}
            onOpen={none}
            onClose={none}
          />
        ))}
        <LeadersView leaders={leaders} cards={[card]} busy={false} said={null} onPromote={none} onReturn={none} />
      </div>
    </>
  );
}
