import { useMemo, useState } from "react";
import { type GalleryClient, GalleryScreen } from "../ugc/GalleryScreen";
import type { PlayerCreature } from "../ugc/playerCreatures";

const cards: PlayerCreature[] = [
  {
    id: "ugc-aaaaaaaaaaaa",
    name: "Іскровий голуб",
    lore: "Механічний голуб, що носить записки між вежами гільдії.",
    faction: "iron-guild",
    element: "electro",
    role: "support",
    attack: "ranged",
    rarity: "common",
    stats: { hp: 30, attack: 3, defense: 1, speed: 6 },
    abilities: ["rune-armor"],
    art: { portrait: "portrait-placeholder" },
    source: "community",
    author: "Тарас",
    status: "active",
    winner: { seasonName: "Зима альфи 2026", place: 1, printRun: 100, printed: 7 },
  },
];

/** The player-card gallery on fixture cards, with the complaint form. */
export function GalleryModule() {
  const [sent, setSent] = useState("");
  const client = useMemo<GalleryClient>(
    () => ({
      creatures: async () => cards,
      report: async (id, reason, text) => setSent(`${id}: ${reason} ${text}`),
    }),
    [],
  );
  return (
    <div className="lab-preview">
      <GalleryScreen client={client} />
      {sent && <p className="muted">Скарга пішла б на сервер: {sent}</p>}
    </div>
  );
}
