import type { FieldBattleReply, FieldBattleSummary } from "@atlas/battle/field";
import type { Army, BandView, LeaderView, NoteView } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../../api";
import { type Roster, rules, scenarios } from "../data";
import { FieldPicker } from "../FieldPicker";
import { Icon } from "../icons";
import { FirstCard } from "../school/FirstCard";
import { time } from "../time";
import { server } from "./api";
import { formatNames, mapSource, NewBattle } from "./NewBattle";
import { type Push, usePush } from "./push";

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
  const [leaders, setLeaders] = useState<LeaderView[]>([]);
  const [said, setSaid] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, army, news] = await Promise.all([server.battles(), server.army(), server.notes()]);
      setBattles(list);
      setHome(army.army);
      setBands(army.bands);
      setNation(army.nation);
      setLeaders(army.leaders);
      setNotes(news);
    } catch (error) {
      setSaid(error instanceof ApiError ? error.message : "Немає зв'язку з сервером.");
    }
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => !document.hidden && void load(), 15_000);
    return () => clearInterval(t);
  }, [load]);

  const push = usePush(load);

  const giveUp = async (id: string) => {
    try {
      await server.leave(id);
    } catch (error) {
      setSaid((error as Error).message);
    }
    void load();
  };

  const picked = scenarios.find((f) => f.id === pick);
  const active = battles.filter((b) => b.status === "active");
  const finished = battles.filter((b) => b.status === "finished");
  const unread = notes.filter((n) => !n.read);
  return (
    <>
      <div className="fb-hall-body">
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
        {active.length > 0 && (
          <section>
            <h2>Твої битви</h2>
            <div className="fb-going">
              {active.map((b) => (
                <Going key={b.id} battle={b} onOpen={() => onOpen(b.id)} onGiveUp={() => giveUp(b.id)} />
              ))}
            </div>
          </section>
        )}
        <section>
          <h2>Нова битва</h2>
          <FieldPicker known={known} pick={pick} onPick={setPick} />
        </section>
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
        {said && <p role="alert">{said}</p>}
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
          onStarted={onStarted}
          onRefused={load}
          onClose={() => setPick(null)}
        />
      )}
    </>
  );
}

function Going(p: { battle: FieldBattleSummary; onOpen: () => void; onGiveUp: () => void }) {
  const { battle: b } = p;
  const [sure, setSure] = useState(false);
  const total = rules.formats[b.format]?.maxTicks ?? 240;
  return (
    <article>
      <h3>{b.name}</h3>
      <small>
        {b.nextTickAt === null
          ? b.mine
            ? "Загони чекають, доки ти їх розставиш"
            : "Ворог шикується під стінами"
          : `${formatNames[b.format]}, ще до ${time((total - b.tick) * b.tickSeconds)}. ${
              b.mine ? `Наказів ${b.points}` : "Залога б'ється сама"
            }`}
      </small>
      <span className="fb-scale">
        <i style={{ width: `${b.own}%` }} />
        <i style={{ width: `${b.foe}%` }} />
      </span>
      <footer>
        <button type="button" className="fb-main" onClick={p.onOpen}>
          {!b.mine ? "Дивитись" : b.nextTickAt === null ? "Розставити" : "До бою"}
        </button>
        {b.mine && (
          <button type="button" className="fb-quiet" onClick={() => (sure ? p.onGiveUp() : setSure(true))}>
            {sure ? "Точно здатися?" : "Здатися"}
          </button>
        )}
      </footer>
    </article>
  );
}

const alerts: Partial<Record<Push["state"], string>> = {
  off: "Сповіщати, коли загін хитається або бій скінчився, навіть якщо гра закрита.",
  on: "Сповіщення прийде, коли загін хитається або бій скінчився.",
  denied: "Сповіщення заборонено в налаштуваннях браузера. Дозволь їх для цього сайту, і вони запрацюють.",
  install: "Щоб отримувати сповіщення на iPhone, додай гру на початковий екран: «Поділитися», «На початковий екран».",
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
