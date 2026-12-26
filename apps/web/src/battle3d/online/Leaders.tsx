import { type ArmyView, heroName, type LeaderView, type PlayerCard } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import heroesJson from "../../../../../content/heroes.json";
import { api } from "../../api";
import { creatureName } from "../../castle/creatures";
import { Ring } from "../../ui/Ring";
import { troubleText } from "../../ui/trouble";
import { clock } from "../../ui/words";
import { leaderRules } from "../data";
import { portraitOf } from "../portraits";
import { server } from "./api";
import { giftBy, Skills } from "./Skills";
import "../battle3d.css";
import "./leaders.css";

const cardsOf = leaderRules.cards;
/** The name they will have as a hero is theirs already. */
export const nameOf = ({ id, creatureId }: Pick<PlayerCard, "id" | "creatureId">): string => {
  const names = cardsOf[creatureId]?.names;
  return names ? heroName(names, id) : creatureName(creatureId);
};
const doing = (l: LeaderView): string =>
  l.battleId ? "веде битву" : l.outUntil ? `оговтається о ${clock(l.outUntil)}` : "чекає наказу";

/** Who can lead: the captain, heroes made of cards, and cards that may become heroes. Pure view; actions go up. */
export function LeadersView(p: {
  leaders: readonly LeaderView[];
  /** Permanent cards that are not heroes. */
  cards: readonly PlayerCard[];
  busy: boolean;
  said: string | null;
  onPromote: (card: string) => void;
  onReturn: (card: string) => void;
}) {
  const heroes = p.leaders.filter((l) => l.id !== "captain").length;
  const room = heroes < heroesJson.maxHeroes;
  // Two cards of one kind differ only by level: the best of each kind is enough to choose from.
  const best = new Map<string, PlayerCard>();
  for (const card of p.cards) {
    const known = best.get(card.creatureId);
    if (!known || card.level > known.level) best.set(card.creatureId, card);
  }
  return (
    <section className="ld">
      <p className="fb-hint">Кожен веде одну битву. З кожною сильнішає його дар, більшає снаги й чарів.</p>
      <ul>
        {p.leaders.map((l) => (
          <li key={l.id} className="ui-slot">
            <Face model={l.model} />
            <div>
              <b>{l.name}</b>
              <small>
                {l.title?.toLowerCase() ?? "капітан"}, рівень {l.level}, {doing(l)}
              </small>
            </div>
            {l.id !== "captain" && !l.battleId && (
              <button type="button" className="fb-quiet" disabled={p.busy} onClick={() => p.onReturn(l.id)}>
                Відпустити
              </button>
            )}
            <Skills of={l} level={l.level} />
          </li>
        ))}
      </ul>
      {best.size > 0 && (
        <>
          <h3>{room ? "Можуть стати героями" : `Більше ${heroesJson.maxHeroes} героїв не втримати`}</h3>
          {room && (
            <p className="fb-hint">
              Без замку героя призначають раз на {heroesJson.nomadChangeAfterHours} годин, із замком будь-коли.
            </p>
          )}
          {room && (
            <ul>
              {[...best.values()].map((c) => (
                <li key={c.id} className="ui-slot">
                  <Face model={cardsOf[c.creatureId]?.model} />
                  <div>
                    <b>{nameOf(c)}</b>
                    <small>
                      {creatureName(c.creatureId).toLowerCase()}, рівень {c.level}
                    </small>
                    {giftBy(cardsOf[c.creatureId]?.gift) && (
                      <small>дар: {giftBy(cardsOf[c.creatureId]?.gift)?.name}</small>
                    )}
                  </div>
                  <button
                    type="button"
                    className="fb-main"
                    disabled={p.busy || c.battleId !== null}
                    onClick={() => p.onPromote(c.id)}
                  >
                    Призначити
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {p.said && (
        <p className="ld-said ui-panel" role="status">
          {p.said}
        </p>
      )}
    </section>
  );
}

function Face({ model }: { model: string | undefined }) {
  return <Ring url={model ? portraitOf(model) : null} side="own" />;
}

/** The leaders of the player's army, as the server knows them. */
export function Leaders({ leaders, onChange }: { leaders: readonly LeaderView[]; onChange: (army: ArmyView) => void }) {
  const [cards, setCards] = useState<PlayerCard[]>([]);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const look = useCallback(async () => {
    const all = (await api<{ cards: PlayerCard[] }>("/cards")).cards;
    setCards(all.filter((c) => c.kind === "permanent" && !c.hero));
  }, []);
  useEffect(() => {
    look().catch((error: unknown) => setSaid(troubleText(error)));
  }, [look]);

  const act = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setSaid(null);
    try {
      await work();
      const [army] = await Promise.all([server.army(), look()]);
      onChange(army);
      setSaid(done);
    } catch (error) {
      setSaid(troubleText(error));
    }
    setBusy(false);
  };
  return (
    <LeadersView
      leaders={leaders}
      cards={cards}
      busy={busy}
      said={said}
      onPromote={(cardId) =>
        void act(() => api("/heroes", { method: "POST", body: { cardId } }), "Новий герой готовий вести загони.")
      }
      onReturn={(cardId) =>
        void act(() => api(`/heroes/${cardId}/return`, { method: "POST" }), "Героя відпущено. Він чекає нижче.")
      }
    />
  );
}
