import type { SubmissionView } from "@atlas/shared";
import { useMemo } from "react";
import { CreateCardScreen } from "../ugc/CreateCardScreen";
import { fakeUgcClient } from "../ugc/fakeClient";

const seed: SubmissionView[] = [
  {
    id: "fake-rejected",
    state: "rejected",
    draft: {
      name: "Вогняний кіт",
      lore: "Спить у печі старої кузні й гріє руки ковалям.",
      faction: "aether-forge",
      element: "fire",
      role: "melee",
      attack: "melee",
      rarity: "rare",
      stats: { hp: 50, attack: 6, defense: 3, speed: 4 },
      abilities: ["rune-armor"],
    },
    art: null,
    reason: "Арт схожий на чужу роботу з інтернету.",
    submittedAt: "2026-12-10T10:00:00.000Z",
    decidedAt: "2026-12-11T10:00:00.000Z",
    createdAt: "2026-12-10T09:00:00.000Z",
    updatedAt: "2026-12-11T10:00:00.000Z",
  },
];

/** The card creator on an in-memory server: make a card, add art, agree to the terms, submit. */
export function CreateCardModule() {
  const client = useMemo(() => fakeUgcClient(seed), []);
  return (
    <div className="lab-preview">
      <CreateCardScreen client={client} />
    </div>
  );
}
