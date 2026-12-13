import type { Creature } from "@atlas/shared";
import { useMemo, useState } from "react";
import { type SeasonClient, SeasonScreen, type SeasonView } from "../ugc/SeasonScreen";

const creature = (id: string, name: string, author: string): Creature => ({
  id,
  name,
  lore: "Істота з конкурсу карток гравців.",
  faction: "grove-wardens",
  element: "earth",
  role: "tank",
  attack: "melee",
  rarity: "common",
  stats: { hp: 60, attack: 3, defense: 4, speed: 2 },
  abilities: ["shield-wall"],
  art: { portrait: "portrait-placeholder" },
  source: "community",
  author,
});

const base = (phase: SeasonView["phase"]): SeasonView => ({
  season: {
    id: "lab",
    name: "Зима альфи 2026",
    votingStart: "2026-12-13T00:00:00Z",
    votingEnd: "2027-01-31T22:00:00Z",
    winners: 1,
  },
  phase,
  cards: [
    {
      creature: creature("ugc-aaaaaaaaaaaa", "Дністровий рак", "Оксана"),
      votes: phase === "finished" ? 7 : null,
      myVote: false,
      mine: false,
      place: phase === "finished" ? 1 : null,
    },
    {
      creature: creature("ugc-bbbbbbbbbbbb", "Іскровий голуб", "Тарас"),
      votes: phase === "finished" ? 3 : null,
      myVote: false,
      mine: true,
      place: null,
    },
  ],
  votesPerPlayer: 3,
  myVotesLeft: 3,
  minPlayerLevel: 2,
});

/** The season contest on fixtures: switch between voting and results. */
export function SeasonModule() {
  const [phase, setPhase] = useState<SeasonView["phase"]>("voting");
  const client = useMemo<SeasonClient>(() => {
    const view = base(phase);
    return {
      current: async () => view,
      vote: async (id) => {
        const card = view.cards.find((c) => c.creature.id === id);
        if (card && !card.myVote) {
          card.myVote = true;
          view.myVotesLeft--;
        }
      },
      unvote: async (id) => {
        const card = view.cards.find((c) => c.creature.id === id);
        if (card?.myVote) {
          card.myVote = false;
          view.myVotesLeft++;
        }
      },
    };
  }, [phase]);
  return (
    <div className="lab-preview">
      <p>
        <button type="button" disabled={phase === "voting"} onClick={() => setPhase("voting")}>
          Голосування
        </button>{" "}
        <button type="button" disabled={phase === "finished"} onClick={() => setPhase("finished")}>
          Підсумки
        </button>
      </p>
      <SeasonScreen key={phase} client={client} />
    </div>
  );
}
