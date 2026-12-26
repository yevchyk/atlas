import { castleGround, champions, duelScenario } from "@atlas/battle/field";
import {
  campaignSchema,
  duelRulesSchema,
  type FieldMap,
  type FieldScenario,
  type PlayerNation,
  type YardView,
} from "@atlas/shared";
import { useMemo, useState } from "react";
import campaignJson from "../../../../content/battle/campaign.json";
import duelJson from "../../../../content/battle/duel.json";
import { fortRules, leaderRules, loadMap, roster, slotRules, sources } from "../battle3d/data";
import { FieldBattle } from "../battle3d/FieldBattle";
import { type LocalFieldGame, playedHere } from "../battle3d/game";
import { worthOf } from "../battle3d/SquadPicker";
import { everybody, strongest } from "../battle3d/squads";
import { nations } from "../battle3d/words";
import { Visit } from "../castle/Visit";
import { InFrame } from "./InFrame";

const all = ["volnytsia", "kniazivstvo", "zona"] as const satisfies readonly PlayerNation[];
const starter = campaignSchema.shape.starter.parse(campaignJson.starter);
const duelRules = duelRulesSchema.parse(duelJson);
const known = roster();

const yardOf = (nation: PlayerNation): YardView => ({
  id: `lab-visit-${nation}`,
  name: "Вовче Гніздо",
  owner: "Соломія",
  nation,
  mine: false,
  levels: { "town-hall": 2, storage: 1, market: 2, infirmary: 1, kurin: 2, hrydnytsia: 2, "stalker-den": 2 },
  places: ["stork", "banner", null, "cauldron", "hives", "star"],
  presents: ["loaf", "pumpkin"],
  greeted: false,
  siege: true,
  score: { own: 3, foe: 2 },
});

interface Duel {
  map: FieldMap;
  scenario: FieldScenario;
  game: LocalFieldGame;
}

/** The first fighters of the Volnytsia with their captain against those of the yard, by the rules of the server. */
async function duelAt({ nation, owner, levels }: YardView): Promise<Duel> {
  const map = await loadMap(duelRules.field);
  const ground = castleGround(map, { x: map.size / 2, y: map.size / 2 }, fortRules);
  if (!ground) throw new Error("no ground for a castle");
  const { troops } = known.context;
  const squads = strongest(everybody(starter.volnytsia ?? {}, troops), troops, slotRules.levels[0]?.hero ?? 1);
  const made = duelScenario(
    map,
    {
      ...{ name: owner, nation, castle: ground.castle, hall: levels["town-hall"] ?? 1 },
      champions: champions(starter[nation] ?? {}, [], troops),
    },
    { name: "Павло", worth: worthOf(squads, known) },
    duelRules,
    troops,
  );
  const captain = leaderRules.captains.volnytsia;
  const led = squads.map(({ troop, count }, i) => ({
    ...{ troop, count },
    ...(i === 0 && captain ? { hero: { id: "captain", ...captain } } : {}),
  }));
  const scenario = { ...made, attacker: { ...made.attacker, squads: led } };
  return { map, scenario, game: playedHere(map, scenario, known.context) };
}

/** Somebody's yard without a server: a present can be left again and again, and their army comes out to meet a guest. */
export function VisitModule() {
  const [nation, setNation] = useState<PlayerNation>("volnytsia");
  const [yard, setYard] = useState(() => yardOf(nation));
  const [duel, setDuel] = useState<Duel | null>(null);
  const from = useMemo(() => sources([]), []);
  const start = (n: PlayerNation) => {
    setNation(n);
    setYard(yardOf(n));
    setDuel(null);
  };
  const over = () => {
    const winner = duel?.game.view.winner;
    setYard({
      ...yard,
      score: {
        own: yard.score.own + Number(winner === "attacker"),
        foe: yard.score.foe + Number(winner === "defender"),
      },
    });
    setDuel(null);
  };
  return (
    <div>
      <p className="muted">
        Чужий двір очима гостя: роздивитись доми, торкнутись речей на майдані, лишити гостинець, вийти на герць.
      </p>
      <p>
        {all.map((n) => (
          <button key={n} type="button" disabled={n === nation} onClick={() => start(n)}>
            {nations[n]}
          </button>
        ))}{" "}
        <button type="button" onClick={() => setYard({ ...yard, greeted: false })}>
          Новий день
        </button>
      </p>
      <InFrame>
        {duel ? (
          <FieldBattle key={duel.game.id} {...duel} roster={known} next="У двір" onLeave={over} />
        ) : (
          <div className="fb fb-hall">
            <Visit
              key={nation}
              yard={yard}
              from={from}
              onPresent={(present) => setYard({ ...yard, presents: [present, ...yard.presents], greeted: true })}
              onDuel={() => void duelAt(yard).then(setDuel)}
              onSiege={() => undefined}
              onBack={() => start(nation)}
            />
          </div>
        )}
      </InFrame>
    </div>
  );
}
