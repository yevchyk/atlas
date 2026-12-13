import type { FeedbackItem, ModerationClient, QueueItem } from "./client";

export const sampleQueue: QueueItem[] = [
  {
    id: "q1",
    authorName: "Оксана",
    draft: {
      name: "Козак-характерник",
      lore: "Пам'ятає Хмельницького й ходить невидимим нічними балками.",
      faction: "grove-wardens",
      element: "air",
      role: "melee",
      attack: "assassin",
      rarity: "rare",
      stats: { hp: 40, attack: 7, defense: 2, speed: 5 },
      abilities: ["last-stand"],
    },
    art: null,
    filterFlags: ["Історична постать: перевірити, чи шанобливо"],
    cost: 21,
    budget: 26,
    submittedAt: "2026-12-12T18:00:00.000Z",
    authorHistory: { approved: 1, rejected: 0 },
  },
  {
    id: "q2",
    authorName: "Тарас",
    draft: {
      name: "Іскровий голуб",
      lore: "Механічний голуб, що носить записки між вежами гільдії.",
      faction: "iron-guild",
      element: "electro",
      role: "support",
      attack: "ranged",
      rarity: "common",
      stats: { hp: 30, attack: 3, defense: 1, speed: 6 },
      abilities: ["rune-armor"],
    },
    art: null,
    filterFlags: [],
    cost: 16,
    budget: 20,
    submittedAt: "2026-12-13T08:00:00.000Z",
    authorHistory: { approved: 0, rejected: 0 },
  },
];

const sampleFeedback: FeedbackItem[] = [
  {
    id: "f1",
    playerName: "Андрій",
    kind: "bug",
    text: "На карті не видно мого замку після перезапуску.",
    page: "/",
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)",
    screen: "390x844",
    createdAt: "2026-12-13T09:30:00.000Z",
  },
];

/** In-memory moderation for the Lab: decisions take the card out of the queue. */
export function fakeModerationClient(): ModerationClient {
  let queue = sampleQueue.map((item) => ({ ...item }));
  return {
    queue: async () => queue,
    approve: async (id) => {
      queue = queue.filter((item) => item.id !== id);
    },
    reject: async (id) => {
      queue = queue.filter((item) => item.id !== id);
    },
    feedback: async () => sampleFeedback,
  };
}
