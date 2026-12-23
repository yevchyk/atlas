import type { FieldBattleReply, FieldBattleSummary } from "@atlas/battle/field";
import { type Army, type BattleFormatId, battleFormatIds, type LeaderView, type NoteView } from "@atlas/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError } from "../../api";
import { type Roster, rules, scenarios } from "../data";
import { time } from "../FieldBattle";
import { type OwnSquad, strongest } from "../squads";
import { server } from "./api";
import { leaderFor, OwnArmy } from "./OwnArmy";
import { type Push, usePush } from "./push";

const formatNames: Record<BattleFormatId, string> = { quick: "Швидка", medium: "Середня", long: "Довга" };
/** A usual battle takes about a hundred ticks. */
const usual = (format: BattleFormatId): string => {
  const minutes = ((rules.formats[format]?.tickSeconds ?? 0) * 100) / 60;
  return minutes < 60 ? `≈ ${Math.round(minutes)} хв` : `≈ ${Math.round(minutes / 30) / 2} год`.replace(".", ",");
};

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
  const [nation, setNation] = useState<string | null>(null);
  const [pick, setPick] = useState(scenarios[0]?.id ?? "");
  const [format, setFormat] = useState<BattleFormatId>("medium");
  const [own, setOwn] = useState(true);
  const [chosen, setChosen] = useState<OwnSquad[] | null>(null);
  const [leaders, setLeaders] = useState<LeaderView[]>([]);
  const [leader, setLeader] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, army, news] = await Promise.all([server.battles(), server.army(), server.notes()]);
      setBattles(list);
      setHome(army.army);
      setNation(army.nation);
      setLeaders(army.leaders);
      setNotes(news);
      if (army.nation === null) setOwn(false);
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

  const squads = useMemo(() => chosen ?? strongest(home, known.troops), [chosen, home, known]);
  const scenario = scenarios.find((s) => s.id === pick);
  if (!scenario) return null;
  const go = async () => {
    setBusy(true);
    setSaid(null);
    try {
      const leads = own ? leaderFor(leaders, leader) : null;
      await onStarted(
        await server.start({
          scenario: pick,
          army: own ? "own" : "scenario",
          format,
          squads: own ? squads : [],
          ...(leads ? { leader: leads.id } : {}),
        }),
      );
    } catch (error) {
      setSaid((error as Error).message);
      setBusy(false);
      void load();
    }
  };
  const giveUp = async (id: string) => {
    try {
      await server.leave(id);
    } catch (error) {
      setSaid((error as Error).message);
    }
    void load();
  };

  const active = battles.filter((b) => b.status === "active");
  const finished = battles.filter((b) => b.status === "finished");
  const unread = notes.filter((n) => !n.read);
  return (
    <>
      <div className="fb-hall-body">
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
            <ul>
              {unread.slice(0, 5).map((n) => (
                <li key={n.id}>
                  <b>{n.title}</b> {n.text}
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
        <Alerts push={push} />
        <h2>Нова битва</h2>
        <div className="fb-scenarios" role="radiogroup" aria-label="Битва">
          {scenarios.map((s) => (
            // biome-ignore lint/a11y/useSemanticElements: a card with a picture is chosen, not a dot
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={s.id === pick}
              className={s.id === pick ? "on" : ""}
              onClick={() => setPick(s.id)}
            >
              <span className="fb-scenario-faces">
                {[
                  s[s.player].squads.find((q) => q.hero) ?? s[s.player].squads[0],
                  s[s.player === "attacker" ? "defender" : "attacker"].squads.at(-1),
                ].map((q, i) => {
                  const url = q && known.portraits[q.hero?.model ?? q.troop];
                  return url ? <img key={i === 0 ? "own" : "foe"} src={url} alt="" /> : null;
                })}
              </span>
              <b>{s.name}</b>
              <small>{s.about}</small>
            </button>
          ))}
        </div>
        <div className="fb-segment" role="radiogroup" aria-label="Скільки триває">
          {battleFormatIds.map((f) => (
            // biome-ignore lint/a11y/useSemanticElements: a segmented switch, not a dot with a label
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={f === format}
              className={f === format ? "on" : ""}
              onClick={() => setFormat(f)}
            >
              {formatNames[f]} <small>{usual(f)}</small>
            </button>
          ))}
        </div>
        <section className="fb-army">
          <div className="fb-segment" role="radiogroup" aria-label="Чиє військо">
            {[true, false].map((mine) => (
              // biome-ignore lint/a11y/useSemanticElements: a segmented switch, not a dot with a label
              <button
                key={String(mine)}
                type="button"
                role="radio"
                aria-checked={mine === own}
                className={mine === own ? "on" : ""}
                disabled={mine && nation === null}
                onClick={() => setOwn(mine)}
              >
                {mine ? "Своїм військом" : "Навчальна"}
              </button>
            ))}
          </div>
          {nation === null && <p className="fb-hint">Обери фракцію у «Війську», і матимеш своїх бійців.</p>}
          {own ? (
            <>
              <OwnArmy
                home={home}
                known={known}
                squads={squads}
                onSquads={setChosen}
                leaders={leaders}
                leader={leader}
                onLeader={setLeader}
              />
              <p className="fb-hint">Половина поранених повертається. Перемога дає здобич і нових бійців.</p>
            </>
          ) : (
            <p className="fb-hint">Військо дає сценарій. Без утрат і без здобичі.</p>
          )}
        </section>
        {finished.length > 0 && (
          <section>
            <h2>Минулі</h2>
            <ul className="fb-past">
              {finished.map((b) => (
                <li key={b.id}>
                  <b>{b.name}</b>
                  <span>{b.winner === "draw" ? "нічия" : b.winner === b.side ? "перемога" : "поразка"}</span>
                  <button type="button" onClick={() => onOpen(b.id)}>
                    Поле
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {said && <p role="alert">{said}</p>}
      </div>
      <footer>
        <small>Карта: © OpenStreetMap contributors, Overture Maps Foundation (ODbL)</small>
        <button type="button" className="fb-main" disabled={busy || (own && squads.length === 0)} onClick={go}>
          На поле
        </button>
      </footer>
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
