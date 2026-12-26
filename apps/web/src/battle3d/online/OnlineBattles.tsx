import type { FieldBattleReply, FieldBattleSummary } from "@atlas/battle/field";
import type { Army, BandView, LeaderView, NationId, NextBattle, NoteView } from "@atlas/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alarm } from "../../ui/Alarm";
import { sceneOf, waxOf } from "../../ui/art";
import { Ring } from "../../ui/Ring";
import { troubleText } from "../../ui/trouble";
import { type Roster, rules, scenarios } from "../data";
import { Icon } from "../icons";
import { FirstCard } from "../school/FirstCard";
import { Fields, Head, type Home, hasGround, nextField, streetOf } from "../Table";
import { facesOf } from "../Versus";
import { Beam } from "../Weigh";
import { server } from "./api";
import { mapSource, NewBattle } from "./NewBattle";
import { type Push, usePush } from "./push";
import { wish } from "./wish";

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
  const [nation, setNation] = useState<NationId | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  /** What the army is now is known: before that a new battle would be offered to nobody. */
  const [met, setMet] = useState(false);
  const [leaders, setLeaders] = useState<LeaderView[]>([]);
  const [terms, setTerms] = useState<NextBattle>({ returnShare: 50, foeShare: 100, novice: 0 });
  const [said, setSaid] = useState<string | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [street, setStreet] = useState<Home>("asked");
  useEffect(() => {
    server.home().then(
      (found) => setStreet(found ?? "none"),
      () => setStreet("lost"),
    );
  }, []);

  const load = useCallback(async () => {
    try {
      const [list, army, news] = await Promise.all([server.battles(), server.army(), server.notes()]);
      setBattles(list);
      setHome(army.army);
      setBands(army.bands);
      setNation(army.nation);
      setLeaders(army.leaders);
      setTerms(army.next);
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

  const finished = battles.filter((b) => b.status === "finished");
  const won = finished.filter((b) => b.winner === b.side).map((b) => b.scenario);
  const next = street === "asked" ? undefined : nextField(won, street);
  /** Without a castle there is no street of one's own to fight on. */
  const wished = scenarios.find((s) => s.id === wish.scenario);
  const ahead = wished?.home && !hasGround(street) ? next : wished;
  useEffect(() => {
    if (!met || street === "asked" || !ahead) return;
    setPick(ahead.id);
    wish.scenario = null;
  }, [met, street, ahead]);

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
  const active = battles.filter((b) => b.status === "active").sort((a, b) => urgency(a) - urgency(b));
  const unread = notes.filter((n) => !n.read);
  /** Battles lie on the table one beside another: this one is in sight, and the key is about it. */
  const deck = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const shown = active[Math.min(at, active.length - 1)];
  const turn = (to: number) => deck.current?.scrollTo({ left: to * deck.current.clientWidth, behavior: "smooth" });
  return (
    <>
      <div className="fb-hall-body bt">
        {lost && <Alarm text={lost} onRetry={() => void load()} />}
        {active.length > 0 ? (
          <div
            ref={deck}
            className="bt-deck"
            onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
          >
            {active.map((b) => (
              <Going key={b.id} battle={b} known={known} onGiveUp={() => giveUp(b.id)} />
            ))}
          </div>
        ) : (
          <div className="bt-deck">
            <article className="bare">{next && <Head over="Наступний бій" name={next.name} />}</article>
          </div>
        )}
        {active.length > 1 && (
          <nav className="bt-dots" aria-label="Битви, що тривають">
            {active.map((b, i) => (
              <button
                key={b.id}
                type="button"
                className={b === shown ? "on" : ""}
                aria-label={b.name}
                onClick={() => turn(i)}
              />
            ))}
          </nav>
        )}
        <Fields onPick={setPick} home={street}>
          {/* Whoever has been in a real one has nothing to learn there. */}
          {met && battles.length === 0 && (
            <FirstCard
              home
              onStart={() => {
                window.location.hash = "#/battles/first";
              }}
            />
          )}
        </Fields>
        {unread.length > 0 && (
          <section className="fb-notes">
            <h2 className="cp-line">
              <span>Новини</span>
            </h2>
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
              <li>
                <button
                  type="button"
                  onClick={() => server.readNotes(unread[0]?.id ?? 0).then(setNotes, () => undefined)}
                >
                  Прочитано
                </button>
              </li>
            </ul>
          </section>
        )}
        {finished.length > 0 && (
          <section>
            <h2 className="cp-line">
              <span>Минулі</span>
            </h2>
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
      <footer className="cp-keys">
        {shown ? (
          <button type="button" className="fb-main wide" onClick={() => onOpen(shown.id)}>
            <Icon name="swords" size={24} />
            {calls(shown)}
          </button>
        ) : (
          <button
            type="button"
            className="fb-main wide"
            aria-haspopup="dialog"
            disabled={!met || !next}
            onClick={() => next && setPick(next.id)}
          >
            Зібрати військо
          </button>
        )}
      </footer>
      {picked && (
        <NewBattle
          scenario={picked}
          {...(picked.home && hasGround(street) ? { place: streetOf(street) } : {})}
          known={known}
          home={home}
          bands={bands}
          nation={nation}
          leaders={leaders}
          next={terms}
          onStarted={onStarted}
          onRefused={load}
          onClose={() => setPick(null)}
        />
      )}
    </>
  );
}

const waits = (b: FieldBattleSummary): boolean => b.mine && b.nextTickAt === null && !b.paused;
/** What waits for the player lies on top; somebody else's hands come last. */
const urgency = (b: FieldBattleSummary): number => (waits(b) ? 0 : b.mine ? 1 : 2);
const calls = (b: FieldBattleSummary): string => (waits(b) ? "Розставити загони" : b.mine ? "До бою" : "Дивитися");

/** How a battle goes, in words: the beam alone does not say whose it is. */
function goes(b: FieldBattleSummary): string {
  if (b.paused) return "Стоїть на паузі";
  if (b.nextTickAt === null) return b.mine ? "Битва чекає" : "Ворог шикується";
  if (b.own > b.foe + 8) return "Гору беруть твої";
  return b.foe > b.own + 8 ? "Ворог тисне" : "Сили рівні";
}

const left = (seconds: number): string =>
  seconds >= 5400 ? `${Math.round(seconds / 3600)} год` : `${Math.max(1, Math.round(seconds / 60))} хв`;

/** One battle on the table: its name over the map, below it whom it is with, how it goes and how long it may last. */
function Going(p: { battle: FieldBattleSummary; known: Roster; onGiveUp: () => void }) {
  const { battle: b, known } = p;
  const [sure, setSure] = useState(false);
  const total = rules.formats[b.format]?.maxTicks ?? 240;
  const field = scenarios.find((s) => s.id === b.scenario);
  const places = {
    siege: sceneOf("siege"),
    duel: sceneOf("castle"),
    guard: waxOf("sight", true),
    lair: null,
    scenario: null,
  };
  const place = places[b.kind];
  const face = place ?? (field ? facesOf(field, known)[1] : known.portraits.wolf);
  return (
    <article>
      <Head over={goes(b)} name={b.name} />
      {sure ? (
        <div className="ui-panel bt-board sure">
          <b>Здати бій?</b>
          <button type="button" className="fb-quiet" onClick={p.onGiveUp}>
            Здатися
          </button>
          <button type="button" className="fb-quiet" onClick={() => setSure(false)}>
            Ні
          </button>
        </div>
      ) : (
        <div className="ui-panel bt-board">
          <Ring url={face} side={b.mine ? "foe" : "own"} />
          <Beam share={(100 * b.own) / Math.max(1, b.own + b.foe)} />
          <span>
            <Icon name="time" size={20} />
            {left((total - b.tick) * b.tickSeconds)}
          </span>
          {b.mine && (
            <button type="button" aria-label="Здатися" onClick={() => setSure(true)}>
              <Icon name="flag" size={24} />
            </button>
          )}
        </div>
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
