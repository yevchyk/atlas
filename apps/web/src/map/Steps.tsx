import type { StepPlace, StepsView, StepView } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { refreshWallet } from "../economy/wallet";
import { sound } from "../sound/player";
import { Price } from "../ui/Resource";
import { troubleText } from "../ui/trouble";
import { far } from "../ui/words";
import { type Around, verbs } from "./around";
import "../battle3d/battle3d.css";
import "./steps.css";

/** Where each step is done; on the map itself there is nowhere to go. */
const hrefs: Record<StepPlace, string | null> = {
  map: null,
  army: "#/battles/army",
  buildings: "#/battles/army/buildings",
  castle: "#/castle",
  fort: "#/battles/fort",
};

/** First steps of a player as the server sees them. `moved` changes when it is time to look again. */
export function useSteps(moved: unknown) {
  const [view, setView] = useState<StepsView | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const look = useCallback(() => {
    api<StepsView>("/steps").then(setView, () => undefined);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `moved` is the reason to look again
  useEffect(look, [look, moved]);
  const claim = async (id: string) => {
    setBusy(true);
    setSaid(null);
    try {
      setView(await api<StepsView>(`/steps/${id}/claim`, { method: "POST" }));
      sound.shake([15, 30, 15]);
      await refreshWallet();
    } catch (error) {
      setSaid(troubleText(error));
    }
    setBusy(false);
  };
  return { view, busy, said, claim, look };
}

/** What to do next: a step that is done and not paid for, otherwise the first one that is not done. */
export function nextStep(steps: readonly StepView[]): StepView | null {
  return steps.find((s) => s.done && !s.claimed) ?? steps.find((s) => !s.done) ?? null;
}

/** One line over the map that says what to do next; a touch opens the whole list. Gone when everything is done. */
export function Steps(p: {
  view: StepsView | null;
  busy: boolean;
  said: string | null;
  onClaim: (id: string) => void;
  /** Where the step is done, if that is a place on the map around the player. */
  goalOf: (step: string) => Around | null;
  /** Shows the goal, or acts at once when the player stands beside it. */
  onGoal: (goal: Around) => void;
}) {
  const [open, setOpen] = useState(false);
  const steps = p.view?.steps ?? [];
  const next = nextStep(steps);
  if (!next) return steps.length > 0 ? <Finale goal={p.goalOf("beast")} onGoal={p.onGoal} /> : null;
  const ready = next.done && !next.claimed;
  const href = hrefs[next.go];
  const goal = ready || href ? null : p.goalOf(next.id);
  return (
    <section className={`fb-panel st ${open ? "open" : ""}`} aria-label="Перші кроки">
      <div className="st-next">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          <small>
            {ready ? "Зроблено" : "Далі"} · {steps.filter((s) => s.claimed).length} з {steps.length}
          </small>
          <b>{next.name}</b>
          {!open && goal && (
            <em>
              {goal.title}: {goal.open ? "просто тут" : `${far(goal.metres)} звідси`}
            </em>
          )}
          {!open && !goal && <span>{ready ? <Price of={next.reward} /> : next.about}</span>}
        </button>
        {ready ? (
          <button type="button" className="fb-main" disabled={p.busy} onClick={() => p.onClaim(next.id)}>
            Забрати
          </button>
        ) : (
          href && (
            <a className="fb-main" href={href}>
              Іти
            </a>
          )
        )}
        {goal && (
          <button
            type="button"
            className="fb-main"
            onClick={() => {
              setOpen(false);
              p.onGoal(goal);
            }}
          >
            {goal.open && goal.kind !== "place" ? verbs[goal.kind] : "Показати"}
          </button>
        )}
      </div>
      {p.said && <p role="alert">{p.said}</p>}
      {open && (
        <ol>
          {steps.map((s) => (
            <li key={s.id} className={s.claimed ? "past" : s.done ? "ready" : ""}>
              <b>
                {s.name}
                {s.claimed && <small> зроблено</small>}
              </b>
              {!s.claimed && (
                <>
                  <span>{s.about}</span>
                  <Price of={s.reward} />
                </>
              )}
              {s.done && !s.claimed && s.id !== next.id && (
                <button type="button" className="fb-quiet" disabled={p.busy} onClick={() => p.onClaim(s.id)}>
                  Забрати нагороду
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const finaleKey = "atlas.steps.finale";
const finaleSeen = (): boolean => {
  try {
    return localStorage.getItem(finaleKey) !== null;
  } catch {
    return false;
  }
};

/** The first steps do not end in silence: a word of praise, and where to go tomorrow. Shown until it is put away. */
function Finale({ goal, onGoal }: { goal: Around | null; onGoal: (goal: Around) => void }) {
  const [gone, setGone] = useState(finaleSeen);
  if (gone) return null;
  const close = () => {
    try {
      localStorage.setItem(finaleKey, "1");
    } catch {
      // A private window says it once more.
    }
    setGone(true);
  };
  return (
    <section className="fb-panel st st-finale" aria-label="Перші кроки пройдено">
      <div className="st-next">
        <div>
          <small>Перші кроки позаду</small>
          <b>Тепер місто твоє</b>
          <span>
            {goal ? `Звір дня: ${goal.title}, ${far(goal.metres)}. ` : "Щодня в районі новий звір дня. "}
            Здолаєш уперше, і він піде з тобою.
          </span>
        </div>
        <button
          type="button"
          className="fb-main"
          onClick={() => {
            close();
            if (goal) onGoal(goal);
          }}
        >
          {goal ? "Показати" : "Гаразд"}
        </button>
      </div>
    </section>
  );
}
