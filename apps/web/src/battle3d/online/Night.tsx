import type { NightPlan, NightReplay, NightView } from "@atlas/battle/field";
import { useCallback, useEffect, useState } from "react";
import { refreshWallet } from "../../economy/wallet";
import { Alarm } from "../../ui/Alarm";
import { sceneOf } from "../../ui/art";
import { Price } from "../../ui/Resource";
import { troubleText } from "../../ui/trouble";
import { clock, nights } from "../../ui/words";
import type { Roster } from "../data";
import { Faces } from "../Faces";
import { Scale } from "../Scale";
import { server } from "./api";
import { watchSays } from "./watch";
import "../battle3d.css";
import "../result.css";
import "./night.css";

export type Last = NonNullable<NightView["last"]>;

const faces = (army: Last["joined"]) => Object.entries(army).map(([troop, count]) => ({ troop, count }));
const some = (of: object) => Object.keys(of).length > 0;

/** "о 03:00", and how long it is till then. */
export function until(at: string, now = Date.now()): string {
  const minutes = Math.max(1, Math.round((Date.parse(at) - now) / 60_000));
  const left = minutes < 60 ? `${minutes} хв` : `${Math.round(minutes / 60)} год`;
  return `о ${clock(at)}, за ${left}`;
}

/** Who comes tonight and how it may go, in one line over the plan of the walls. */
export function TonightSign({ plan }: { plan: NightPlan }) {
  const { tone, short } = watchSays(plan.odds);
  return (
    <a className="ui-panel nt-sign" href="#/battles/night">
      <span>
        <small>Цієї ночі</small>
        <b>{plan.horde.name}</b>
        <small>{plan.horde.way}</small>
      </span>
      <span className={`nt-watch ${tone}`}>
        <small>Дозорець</small>
        <b>{short}</b>
      </span>
    </a>
  );
}

const Balance = ({ plan }: { plan: NightPlan }) => (
  <span className="nt-odds">
    <span>
      <b>{plan.worth}</b>
      <small>орда</small>
    </span>
    <span>
      <b className="own">{plan.own}</b>
      <small>залога</small>
    </span>
  </span>
);

/** The castle at night: how the last one went, then who comes next. */
export function NightPage({ known, onReplay }: { known: Roster; onReplay: (night: NightReplay) => void }) {
  const [last, setLast] = useState<Last | null>(null);
  const [plan, setPlan] = useState<NightPlan | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setSaid(null);
    try {
      // The plan of the next night is made after the last one has been settled.
      const night = await server.night();
      setPlan(await server.nightPlan());
      setLast(night.last);
    } catch (error) {
      setSaid(troubleText(error));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setSaid(null);
    try {
      await work();
    } catch (error) {
      setSaid(troubleText(error));
    }
    setBusy(false);
  };
  const doings = {
    busy,
    said,
    known,
    onWatch: () => run(async () => onReplay(await server.nightReplay())),
    onTake: () =>
      run(async () => {
        setLast((await server.claimNight()).last);
        await refreshWallet();
      }),
  };
  if (!plan) {
    return <div className="fb-hall-body">{said ? <Alarm text={said} onRetry={load} /> : <p>Питаємо вартових…</p>}</div>;
  }
  return last && !last.seen ? <LastNight last={last} {...doings} /> : <Tonight plan={plan} last={last} {...doings} />;
}

interface Doings {
  known: Roster;
  busy: boolean;
  said: string | null;
  onWatch: () => void;
  onTake: () => void;
}

export function LastNight({ last, known, busy, said, onWatch, onTake }: Doings & { last: Last }) {
  const { won, held, loot, joined, broken } = last;
  return (
    <>
      <img className="ui-scene" src={sceneOf(won ? "victory" : "defeat") ?? ""} alt="" />
      <div className="fb-hall-body fb-assault">
        <section className="ui-panel nt">
          <header>
            <h1>{won ? "Замок вистояв!" : "Орда прорвалась"}</h1>
            <p className="fb-odds">
              {last.horde}, сила <b>{last.worth}</b>
            </p>
          </header>
          <div className="nt-left">
            <small>залога {last.own}%</small>
            <Scale own={last.own} foe={last.foe} />
            <small>орда {last.foe}%</small>
          </div>
          {won ? (
            <dl className="nt-facts">
              <dt>Тримаєшся</dt>
              <dd>
                {nights(held)} {held > 1 && "поспіль"}
              </dd>
              {some(loot) && (
                <>
                  <dt>Здобич</dt>
                  <dd>
                    <Price of={loot} />
                  </dd>
                </>
              )}
            </dl>
          ) : (
            <p>
              {broken > 0 ? `Зламано укріплень: ${broken}. ` : ""}Усі живі, скарбниця ціла. {last.advice}
            </p>
          )}
          {some(joined) && (
            <div className="nt-joined">
              <h2>Лишились у тебе</h2>
              <Faces squads={faces(joined)} known={known} side="own" />
            </div>
          )}
          <footer>
            {said && <p role="alert">{said}</p>}
            <div className="nt-buttons">
              {last.replay && (
                <button type="button" className="fb-quiet" disabled={busy} onClick={onWatch}>
                  Подивитись
                </button>
              )}
              <button type="button" className="fb-main" disabled={busy} onClick={onTake}>
                {won ? "Забрати" : "Далі"}
              </button>
            </div>
          </footer>
        </section>
      </div>
    </>
  );
}

export function Tonight({ plan, last, known, busy, said, onWatch }: Doings & { plan: NightPlan; last: Last | null }) {
  const { horde, held, loot, staysIn } = plan;
  const watch = watchSays(plan.odds);
  return (
    <>
      <img className="ui-scene" src={sceneOf("siege") ?? ""} alt="" />
      <div className="fb-hall-body fb-assault">
        <section className="ui-panel nt">
          <header>
            <h1>{horde.name}</h1>
            <p className="fb-odds">прийде {until(plan.strikesAt)}</p>
          </header>
          <Faces squads={horde.squads.map((s) => ({ ...s, count: s.count ?? 1 }))} known={known} side="foe" />
          <Balance plan={plan} />
          <p className={`nt-say ${watch.tone}`}>{watch.say}</p>
          <p>
            {horde.about} <b>{horde.advice}</b>
          </p>
          <dl className="nt-facts">
            <dt>Вистоїш</dt>
            <dd>
              <Price of={loot} />
            </dd>
            {held > 0 && (
              <>
                <dt>Поспіль</dt>
                <dd>{nights(held)}</dd>
              </>
            )}
            {last && last.best > held && (
              <>
                <dt>Найдовше</dt>
                <dd>{nights(last.best)}</dd>
              </>
            )}
          </dl>
          <p className="fb-hint">
            {staysIn === 1
              ? "Вистоїш цієї ночі, і частина орди лишиться в тебе."
              : `Ще ${nights(staysIn)} без поразки, і частина орди лишиться в тебе.`}{" "}
            Замок б'ється сам, поки ти спиш. Ніхто не загине.
          </p>
          <footer>
            {said && <p role="alert">{said}</p>}
            <div className="nt-buttons">
              {last?.replay && (
                <button type="button" className="fb-quiet" disabled={busy} onClick={onWatch}>
                  Минула ніч
                </button>
              )}
              <a className="fb-main" href="#/battles/fort">
                До стін
              </a>
            </div>
          </footer>
        </section>
      </div>
    </>
  );
}
