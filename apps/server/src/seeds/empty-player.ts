import { type SeedScenario, seedIds } from "./types";

export const emptyPlayer: SeedScenario = {
  name: "empty-player",
  description: "Один гравець без нічого — старт нової гри.",
  async run(pool) {
    await pool.query("INSERT INTO players (id, name) VALUES ($1, $2)", [seedIds.testPlayer, "Тестовий гравець"]);
  },
};
