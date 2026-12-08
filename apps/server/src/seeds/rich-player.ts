import { changeWallet } from "../economy/wallet";
import { type SeedScenario, seedIds } from "./types";

/** Starting amounts for testing spending: enough for a few buildings, a little of every rare resource. */
export const richPlayerBalances = { gold: 10_000, wood: 50, ore: 50, mercury: 10, sulfur: 10, crystal: 10, gems: 10 };

export const richPlayer: SeedScenario = {
  name: "rich-player",
  description: "Тестовий гравець із ресурсами: 10 000 золота, по 50 дерева й руди, по 10 рідкісних.",
  async run(pool) {
    await pool.query("INSERT INTO players (id, name) VALUES ($1, $2)", [seedIds.testPlayer, "Тестовий гравець"]);
    // Through the wallet, so the ledger matches the balances.
    await changeWallet(pool, seedIds.testPlayer, richPlayerBalances, { reason: "dev_grant", ref: "seed:rich-player" });
  },
};
