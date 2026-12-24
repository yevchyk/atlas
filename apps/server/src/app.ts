import cookie from "@fastify/cookie";
import Fastify, { type FastifyInstance } from "fastify";
import { registerArmyRoutes } from "./army/routes";
import { registerAuthRoutes } from "./auth/routes";
import { registerBattleRoutes } from "./battles/routes";
import { registerCardRoutes } from "./cards/routes";
import { registerCastleRoutes } from "./castle/routes";
import type { Config } from "./config";
import type { Pool } from "./db/pool";
import { registerWalletRoutes } from "./economy/routes";
import { registerTradeRoutes } from "./economy/trade-routes";
import { registerFieldRoutes } from "./field/routes";
import { httpTiles, type TileSource } from "./field/tiles";
import { registerHeroRoutes } from "./heroes/routes";
import { registerOutpostRoutes } from "./outposts/routes";
import { registerPlayerRoutes } from "./player/routes";
import { registerPushRoutes } from "./push/routes";
import { registerLocationRoutes } from "./routes/location";
import { registerChestRoutes } from "./world/chests";
import { registerLairRoutes } from "./world/lair-routes";
import { registerNearbyRoutes } from "./world/nearby-routes";
import { registerWorldRoutes } from "./world/routes";

export interface AppOptions {
  config: Config;
  /** Database pool. Routes that need the database are registered only when it is given. */
  pool?: Pool;
  logger?: boolean;
  /** Map tiles that battle fields are cut from; the service in the config by default. */
  tiles?: TileSource;
}

/** Builds the HTTP app without listening, so tests can call it with app.inject(). */
export function buildApp({
  config,
  pool,
  logger = false,
  tiles = httpTiles(config.tilesUrl),
}: AppOptions): FastifyInstance {
  const app = Fastify({ logger });
  app.register(cookie);

  app.get("/health", async () => ({
    status: "ok",
    devMode: config.devMode,
  }));

  // Auth first: its hook puts the session player on every request registered after it.
  if (pool) registerAuthRoutes(app, config, pool);
  registerLocationRoutes(app, config, pool);
  if (pool) {
    registerWorldRoutes(app, config, pool);
    registerNearbyRoutes(app, pool);
    registerChestRoutes(app, pool);
    registerPlayerRoutes(app, pool);
    registerWalletRoutes(app, config, pool);
    registerOutpostRoutes(app, config, pool);
    registerTradeRoutes(app, config, pool);
    registerCardRoutes(app, config, pool);
    registerLairRoutes(app, config, pool);
    registerBattleRoutes(app, pool);
    registerCastleRoutes(app, pool);
    registerHeroRoutes(app, pool);
    registerArmyRoutes(app, pool);
    registerFieldRoutes(app, pool, tiles);
    registerPushRoutes(app, pool);
  }

  return app;
}
