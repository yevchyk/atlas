import type { FieldBattleReply, FieldBattleSummary } from "@atlas/battle/field";
import type { Army, BandView, LeaderView, NextBattle, NoteView } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { Alarm } from "../../ui/Alarm";
import { sceneOf } from "../../ui/art";
import { Ring } from "../../ui/Ring";
import { troubleText } from "../../ui/trouble";
import { type Roster, rules, scenarios } from "../data";
import { FieldPicker, facesOf } from "../FieldPicker";
import { Icon } from "../icons";
import { FirstCard } from "../school/FirstCard";
import { server } from "./api";
import { mapSource, NewBattle } from "./NewBattle";
import { type Push, usePush } from "./push";

/** The field a finished battle leads to: opened once, as soon as the table is there. */
export const wish: { scenario: string | null } = { scenario: null };

interface Props {
  known: Roster;
  onOpen: (id: string) => Promise<void>;
  onStarted: (reply: FieldBattleReply) => Promise<void>;
}

/** Battles that go on, news about them, and the way to a new one. */
export function OnlineBattles({ known, onOpen, onStarted }: Props) {
  const [battles, setBattles] = useState<FieldBattleSummary[]>([]);
  const [notes, setNotes] = useState<NoteView[]>([]);
  const [home, setHome] = useState<Army>({});
  const [bands, setBands] = useState<BandView[]>([]);
  const [nation, setNation] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  /** What the army is now is known: before that a new battle would be offered to nobody. */
  const [met, setMet] = useState(false);
  const [leaders, setLeaders] = useState<LeaderView[]>([]);
  const [next, setNext] = useState<NextBattle>({ returnShare: 50, foeShare: 100, novice: 0 });
  const [said, setSaid] = useState<string | null>(null);
  const [lost, setLost] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, army, news] = await Promise.all([server.battles(), server.army(), server.notes()]);
      setBattles(list);
      setHome(army.army);
      setBands(army.bands);
      setNation(army.nation);
      setLeaders(army.leaders);
      setNext(army.next);
      setNotes(news);
      setLost(null);
      setMet(true);
    } catch (error) {
      setLost(troubleText(error));
    }
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => !document.hidden && void load(), 15_000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (!met || !wish.scenario) return;
    setPick(wish.scenario);
    wish.scenario = null;
  }, [met]);

  const push = usePush(load);

  const giveUp = async (id: string) => {
    try {
      await server.leave(id);
    } catch (error) {
      setSaid(troubleText(error));
    }
    void load();
  };

  const picked = scenarios.find((f) => f.id === pick);
  const active = battles.filter((b) => b.status === "active");
  const finished = battles.filter((b) => b.status === "finished");
  const unread = notes.filter((n) => !n.read);
  return (
    <>
      <div className="fb-hall-body fb-table">
        {lost && <Alarm text={lost} onRetry={() => void load()} />}
        {/* The table with the map: battles that go on lie on it. */}
        <div className="fb-going">
          {active.map((b) => (
            <Going key={b.id} battle={b} known={known} onOpen={() => onOpen(b.id)} onGiveUp={() => giveUp(b.id)} />
          ))}
        </div>
        <FieldPicker onPick={setPick} />
        <FirstCard
          home
          onStart={() => {
            window.location.hash = "#/battles/first";
          }}
        />
        {unread.length > 0 && (
          <section className="fb-notes">
            <div className="fb-army-head">
              <h2>Новини</h2>
              <span />
              <button
                type="button"
                onClick={() => server.readNotes(unread[0]?.id ?? 0).then(setNotes, () => undefined)}
              >
                Прочитано
              </button>
            </div>
            <ul className="ui-panel">
              {unread.slice(0, 3).map((n) => (
                <li key={n.id}>
                  <Icon name="rally" size={24} />
                  <span>
                    <b>{n.title}</b>
                    <small>{n.text}</small>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {finished.length > 0 && (
          <section>
            <h2>Минулі</h2>
            <ul className="ui-panel fb-past">
              {finished.map((b) => (
                <li key={b.id}>
                  <Icon name={b.winner === b.side ? "star" : b.winner === "draw" ? "pause" : "skull"} size={22} />
                  <span>
                    <b>{b.name}</b>
                    <small>{b.winner === "draw" ? "Нічия" : b.winner === b.side ? "Перемога" : "Поразка"}</small>
                  </span>
                  <button type="button" onClick={() => onOpen(b.id)}>
                    Поле
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <Alerts push={push} />
        {said && <Alarm text={said} />}
        <small className="fb-source">{mapSource}</small>
      </div>
      {picked && (
        <NewBattle
          scenario={picked}
          known={known}
          home={home}
          bands={bands}
          nation={nation}
          leaders={leaders}
          next={next}
          onStarted={onStarted}
          onRefused={load}
          onClose={() => setPick(null)}
        />
      )}
    </>
  );
}

/** How a battle goes, in words: the bar alone does not say whose it is. */
function goes(b: FieldBattleSummary): string {
  if (b.paused) return "Стоїть на паузі";
  if (b.nextTickAt === null) return b.mine ? "Розстав загони" : "Ворог шикується";
  if (b.own > b.foe + 8) return "Ти береш гору";
  return b.foe > b.own + 8 ? "Ворог тисне" : "Сили рівні";
}

const left = (seconds: number): string =>
  seconds >= 5400 ? `${Math.round(seconds / 3600)} год` : `${Math.max(1, Math.round(seconds / 60))} хв`;

/** One battle as a plate on the map: whom it is with, how it goes and how long it may last. */
function Going(p: { battle: FieldBattleSummary; known: Roster; onOpen: () => void; onGiveUp: () => void }) {
  const { battle: b, known } = p;
  const [sure, setSure] = useState(false);
  const total = rules.formats[b.format]?.maxTicks ?? 240;
  const field = scenarios.find((s) => s.id === b.scenario);
  const face = b.kind === "siege" ? sceneOf("siege") : field ? facesOf(field, known)[1] : known.portraits.wolf;
  return (
    <article>
      <button type="button" className="fb-going-open" onClick={p.onOpen}>
        <Ring url={face} side={b.mine ? "foe" : "own"} />
        <span>
          <b>{b.name}</b>
          <small>{goes(b)}</small>
          <span className="fb-bar">
            <i style={{ width: `${(100 * b.own) / Math.max(1, b.own + b.foe)}%` }} />
          </span>
        </span>
        <em>
          <Icon name="time" size={18} />
          {left((total - b.tick) * b.tickSeconds)}
        </em>
      </button>
      {b.mine && !sure && (
        <button type="button" className="fb-going-flag" aria-label="Здатися" onClick={() => setSure(true)}>
          <Icon name="retreat" size={20} />
        </button>
      )}
      {sure && (
        <footer>
          <span>Здати бій?</span>
          <button type="button" className="fb-quiet" onClick={p.onGiveUp}>
            Здатися
          </button>
          <button type="button" className="fb-quiet" onClick={() => setSure(false)}>
            Ні
          </button>
        </footer>
      )}
    </article>
  );
}

const alerts: Partial<Record<Push["state"], string>> = {
  off: "Покликати, коли бій скінчиться?",
  on: "Покличемо, коли бій скінчиться.",
  install: "Додай гру на початковий екран, і вона кликатиме тебе в бій.",
};

function Alerts({ push: { state, busy, trouble, turn } }: { push: Push }) {
  const about = alerts[state];
  if (!about) return null;
  return (
    <section className="fb-alerts">
      <p>{trouble ? "Не вдалося ввімкнути. Спробуй ще раз трохи згодом." : about}</p>
      {(state === "on" || state === "off") && (
        <button type="button" disabled={busy} onClick={() => turn(state === "off")}>
          {state === "on" ? "Вимкнути" : "Увімкнути"}
        </button>
      )}
    </section>
  );
}
