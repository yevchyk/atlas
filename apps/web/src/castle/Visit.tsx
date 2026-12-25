import {
  type Building,
  buildingSchema,
  buildingsFor,
  castleRulesSchema,
  type TroopSources,
  type YardView,
} from "@atlas/shared";
import { useMemo, useState } from "react";
import buildingsJson from "../../../../content/buildings.json";
import rulesJson from "../../../../content/castle/rules.json";
import { Icon } from "../battle3d/icons";
import { nations } from "../battle3d/words";
import { type TownHouse, TownView } from "../town3d/TownView";
import { useBack } from "../ui/back";
import { presentOf, presentRules } from "./presents";
import { wordsOf } from "./shelf";
import "./decor.css";
import "./visit.css";

const all: Building[] = buildingsJson.map((b) => buildingSchema.parse(b));
const { nations: factions } = castleRulesSchema.parse(rulesJson);
const nothing = () => undefined;

/** Houses of somebody's castle as a guest sees them: names and levels, nothing to do there. */
export function housesOf({ nation, levels }: Pick<YardView, "nation" | "levels">, from: TroopSources): TownHouse[] {
  const plain = { works: null, hurt: false, mark: null };
  return [
    ...buildingsFor(factions[nation], all).map((b) => ({
      ...plain,
      id: b.id,
      name: b.name,
      level: levels[b.id] ?? 0,
      most: b.levels.length,
    })),
    ...from.dwellings
      .filter((d) => d.nation === nation)
      .map((d) => ({ ...plain, id: d.id, name: d.name, level: levels[d.id] ?? 0, most: d.cost.length })),
  ];
}

export interface VisitProps {
  yard: YardView;
  from: TroopSources;
  busy?: boolean | undefined;
  message?: string | null | undefined;
  onPresent: (present: string) => void;
  /** Calls their army out to a friendly battle. */
  onDuel?: (() => void) | undefined;
  /** Without it nobody speaks of a siege. */
  onSiege?: (() => void) | undefined;
  onBack: () => void;
}

/** Somebody's yard: a guest looks round it and leaves a present on the table. Pure view, actions go up. */
export function Visit(p: VisitProps) {
  const { yard, from } = p;
  const [chosen, setChosen] = useState<string | null>(null);
  /** The present in hand; it is seen on the table before it is left there. */
  const [hand, setHand] = useState<string | null>(null);
  /** The guest came to look at the table. */
  const [near, setNear] = useState(false);
  const houses = useMemo(() => housesOf(yard, from), [yard, from]);
  const house = houses.find((h) => h.id === chosen);
  const holds = hand !== null && !yard.greeted ? hand : null;
  const back = () => (holds ? setHand(null) : near ? setNear(false) : p.onBack());
  return (
    <>
      <header className="ui-top vs-top">
        <button type="button" className="fb-round" aria-label="Назад" onClick={back}>
          <Icon name="back" />
        </button>
        <h1 className="ui-plate">
          {yard.owner}
          <small>
            {nations[yard.nation]}, ратуша {yard.levels["town-hall"] ?? 1} рівня
          </small>
        </h1>
      </header>
      <TownView
        name={yard.id}
        nation={yard.nation}
        houses={houses}
        now={Date.now}
        chosen={chosen}
        onChoose={(id) => {
          setNear(false);
          setChosen(id);
        }}
        onTake={nothing}
        things={yard.places}
        place={null}
        onPlace={nothing}
        onTouched={wordsOf}
        presents={holds ? [holds, ...yard.presents] : yard.presents}
        onTable={() => setNear(true)}
        atTable={holds !== null || near}
      >
        {house && (
          <p className="town-said ui-panel" role="status">
            {house.name}
            {house.level > 0 ? `, рівень ${house.level}` : ": ще не збудовано"}
          </p>
        )}
        {holds ? (
          <Choice
            present={holds}
            busy={p.busy}
            onChoose={setHand}
            onLeave={() => {
              // The eye stays at the table: the present stands there now.
              setNear(true);
              p.onPresent(holds);
            }}
            onClose={() => setHand(null)}
          />
        ) : (
          !house && (
            <div className="vs-keys">
              {yard.greeted ? (
                <p className="ui-plate">
                  <Icon name="tick" size={20} />
                  Твій гостинець на столі. Завтра можна принести новий.
                </p>
              ) : (
                <button type="button" className="fb-main" onClick={() => setHand(presentRules.presents[0]?.id ?? null)}>
                  <Icon name="gift" size={26} />
                  Лишити гостинець
                </button>
              )}
              {(p.onDuel || p.onSiege) && (
                <span>
                  {p.onDuel && (
                    <button type="button" className={yard.greeted ? "fb-main" : "fb-quiet"} onClick={p.onDuel}>
                      <Icon name="swords" size={26} />
                      Герць
                      {yard.score.own + yard.score.foe > 0 && (
                        <span className="vs-score">
                          {yard.score.own} : {yard.score.foe}
                        </span>
                      )}
                    </button>
                  )}
                  {p.onSiege && (
                    <button type="button" className="fb-quiet" onClick={p.onSiege}>
                      <Icon name="gate" size={26} />
                      Облога
                    </button>
                  )}
                </span>
              )}
            </div>
          )
        )}
        {p.message && (
          <p className="town-said ui-panel" role="alert">
            {p.message}
          </p>
        )}
      </TownView>
    </>
  );
}

/** Which present to leave: the one in hand already stands on the table. */
function Choice(p: {
  present: string;
  busy?: boolean | undefined;
  onChoose: (present: string) => void;
  onLeave: () => void;
  onClose: () => void;
}) {
  useBack(p.onClose);
  return (
    <section className="yd vs" aria-label="Гостинець">
      <div className="vs-list" role="radiogroup" aria-label="Що лишити">
        {presentRules.presents.map((x) => (
          // biome-ignore lint/a11y/useSemanticElements: big words to press, not dots
          <button
            key={x.id}
            type="button"
            role="radio"
            aria-checked={x.id === p.present}
            onClick={() => p.onChoose(x.id)}
          >
            {x.name}
          </button>
        ))}
      </div>
      <p className="yd-about" aria-live="polite">
        <small>{presentOf(p.present)?.line}</small>
      </p>
      <button type="button" className="fb-main" disabled={p.busy} onClick={p.onLeave}>
        Лишити на столі
      </button>
    </section>
  );
}
