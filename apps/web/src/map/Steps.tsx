import type { StepPlace, StepsView, StepView } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { Icon } from "../battle3d/icons";
import { refreshWallet } from "../economy/wallet";
import { sound } from "../sound/player";
import { signOf } from "../ui/art";
import { Moment } from "../ui/Moment";
import { Price } from "../ui/Resource";
import { troubleText } from "../ui/trouble";
import { far } from "../ui/words";
import type { Around } from "./around";
import { inCircle, way } from "./reach";
import { Toward } from "./Toward";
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

/** One line over the plate that says what to do next; a touch does it or shows the way. Gone when all is done. */
export function Steps(p: {
  view: StepsView | null;
  /** The first battle comes before any errand: only what is already earned is offered. */
  beginner: boolean;
  /** On the way it is the same, the map matters more. */
  walks: boolean;
  busy: boolean;
  onClaim: (id: string) => void;
  /** Where the step is done, if that is a place on the map around the player. */
  goalOf: (step: string) => Around | null;
  onGoal: (goal: Around) => void;
  /** All the steps, with every word about them. */
  onAll: () => void;
}) {
  const steps = p.view?.steps ?? [];
  const next = nextStep(steps);
  if (!next) return steps.length > 0 ? <Finale goal={p.goalOf("beast")} onGoal={p.onGoal} /> : null;
  if ((p.beginner || p.walks) && !next.done) return null;
  const words = (
    <>
      <small>
        {steps.filter((s) => s.claimed).length + 1}/{steps.length}
      </small>
      <b>{next.name}</b>
    </>
  );
  if (next.done) {
    return (
      <button
        type="button"
        className={Object.keys(next.reward).length > 2 ? "st ready rich" : "st ready"}
        disabled={p.busy}
        onClick={() => p.onClaim(next.id)}
      >
        <Icon name="check" size={20} />
        <b>{next.told}</b>
        <Price of={next.reward} />
      </button>
    );
  }
  const href = hrefs[next.go];
  if (href) {
    return (
      <a className="st" href={href}>
        {words}
        <em>Іти</em>
      </a>
    );
  }
  const goal = p.goalOf(next.id);
  return (
    <button type="button" className="st" onClick={() => (goal ? p.onGoal(goal) : p.onAll())}>
      {words}
      <em>
        {goal && !inCircle(goal.metres) && <Toward by={goal.toward} />}
        {!goal ? "Як?" : goal.kind === "site" ? "Поруч" : way(goal.metres)}
      </em>
    </button>
  );
}

/** The first steps that are left, for the diary: the next one with every word about it, the rest by name. */
export function StepList(p: { view: StepsView; busy: boolean; said: string | null; onClaim: (id: string) => void }) {
  const { steps } = p.view;
  const left = steps.filter((s) => !s.claimed);
  if (left.length === 0) return null;
  const next = left.find((s) => !s.done);
  return (
    <section className="st-list" aria-label="Перші кроки">
      <h3>
        Перші кроки{" "}
        <small>
          {steps.length - left.length} з {steps.length}
        </small>
      </h3>
      {p.said && <p role="alert">{p.said}</p>}
      <ol>
        {left.map((s) => (
          <li key={s.id} className={s.done ? "ready" : undefined}>
            <b>{s.done ? s.told : s.name}</b>
            {s.done ? (
              <button type="button" className="fb-main" disabled={p.busy} onClick={() => p.onClaim(s.id)}>
                <Price of={s.reward} />
              </button>
            ) : (
              <Price of={s.reward} />
            )}
            {s === next && <span>{s.about}</span>}
          </li>
        ))}
      </ol>
      <p>Далі місто живе щодня: уранці новий звір, удень гості у дворі, увечері варта на мурах.</p>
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

/** The first steps do not end in silence: a word of praise, and where to go tomorrow. Shown once. */
function Finale({ goal, onGoal }: { goal: Around | null; onGoal: (goal: Around) => void }) {
  const [gone, setGone] = useState(finaleSeen);
  if (gone) return null;
  return (
    <Moment
      over="Перші кроки позаду"
      title="Тепер місто твоє"
      art={<img src={signOf("nav-map") ?? ""} alt="" />}
      button={goal ? "Де звір дня?" : "Гаразд"}
      onClose={() => {
        try {
          localStorage.setItem(finaleKey, "1");
        } catch {
          // A private window says it once more.
        }
        setGone(true);
        if (goal) onGoal(goal);
      }}
    >
      <p>
        {goal ? `Звір дня: ${goal.title}, ${far(goal.metres)}. ` : "Щодня в районі новий звір дня. "}
        Здолаєш уперше, і він піде з тобою.
      </p>
    </Moment>
  );
}
