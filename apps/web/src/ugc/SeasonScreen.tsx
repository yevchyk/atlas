import type { Creature } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "../api";
import { CardPreview } from "./CardPreview";

export interface SeasonView {
  season: { id: string; name: string; votingStart: string; votingEnd: string; winners: number };
  phase: "upcoming" | "voting" | "finished";
  cards: { creature: Creature; votes: number | null; myVote: boolean; mine: boolean; place: number | null }[];
  votesPerPlayer: number;
  myVotesLeft: number;
  minPlayerLevel: number;
}

export interface SeasonClient {
  current(): Promise<SeasonView | null>;
  vote(creatureId: string): Promise<void>;
  unvote(creatureId: string): Promise<void>;
}

export const serverSeasonClient: SeasonClient = {
  current: async () => (await api<{ season: SeasonView | null }>("/ugc/season/current")).season,
  vote: async (creatureId) => {
    await api("/ugc/season/vote", { method: "POST", body: { creatureId } });
  },
  unvote: async (creatureId) => {
    await api(`/ugc/season/vote/${creatureId}`, { method: "DELETE" });
  },
};

const date = (iso: string) => new Date(iso).toLocaleDateString("uk-UA", { day: "numeric", month: "long" });

/** The season contest: vote for the player cards you like. Winners get a frame and a limited print, not power. */
export function SeasonScreen({ client }: { client: SeasonClient }) {
  const [view, setView] = useState<SeasonView | null | undefined>(undefined);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setView(await client.current());
    } catch {
      setError("Сервер недоступний.");
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (creatureId: string, voted: boolean) => {
    setError("");
    try {
      if (voted) await client.unvote(creatureId);
      else await client.vote(creatureId);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Сервер недоступний.");
    }
  };

  if (view === undefined) return <p className="muted">Завантажую…</p>;
  if (view === null) return <p className="muted">Сезонів поки немає.</p>;

  return (
    <div className="season">
      <h2>{view.season.name}</h2>
      {view.phase === "upcoming" && <p>Голосування почнеться {date(view.season.votingStart)}.</p>}
      {view.phase === "voting" && (
        <p>
          Голосування до {date(view.season.votingEnd)}. У тебе {view.myVotesLeft} з {view.votesPerPlayer} голосів
          {view.minPlayerLevel > 1 && ` (з ${view.minPlayerLevel} рівня)`}. Кількість голосів побачимо після завершення.
        </p>
      )}
      {view.phase === "finished" && (
        <p>
          Голосування завершено.{" "}
          {view.cards.some((card) => card.place !== null)
            ? "Переможці сезону отримують особливу рамку й обмежений тираж."
            : "Цього разу переможців немає: жодна картка не отримала голосів."}
        </p>
      )}
      <p className="muted">Перемога дає оформлення, а не силу: характеристики картки не змінюються.</p>
      {error && <p className="error">{error}</p>}
      {view.cards.length === 0 && <p className="muted">Цього сезону ще немає карток.</p>}
      {view.cards.map((card) => (
        <div key={card.creature.id} className="gallery-item">
          {view.phase === "finished" && (
            <p className={card.place !== null ? "winner-place" : "muted"}>
              {card.place !== null ? `${card.place} місце · ` : ""}
              {card.votes} голосів
            </p>
          )}
          <CardPreview
            draft={card.creature}
            artUrl={card.creature.art.url}
            author={card.creature.author}
            winner={card.place !== null ? { seasonName: view.season.name, place: card.place } : null}
          />
          {view.phase === "voting" &&
            (card.mine ? (
              <p className="muted">Твоя картка</p>
            ) : (
              <button
                type="button"
                className={card.myVote ? "voted" : "vote"}
                disabled={!card.myVote && view.myVotesLeft === 0}
                onClick={() => toggle(card.creature.id, card.myVote)}
              >
                {card.myVote ? "★ Мій голос (зняти)" : "☆ Голосувати"}
              </button>
            ))}
        </div>
      ))}
    </div>
  );
}
