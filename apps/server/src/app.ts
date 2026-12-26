import compress from "@fastify/compress";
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
import { registerGuardRoutes } from "./field/guard-routes";
import { registerFieldRoutes } from "./field/routes";
import { httpTiles, type TileSource } from "./field/tiles";
import { registerHeroRoutes } from "./heroes/routes";
import { registerOutpostRoutes } from "./outposts/routes";
import { registerPlayerRoutes } from "./player/routes";
import { registerPushRoutes } from "./push/routes";
import { registerLocationRoutes } from "./routes/location";
import { registerWeb, withoutApi } from "./web";
import { registerChestRoutes } from "./world/chests";
import { registerFindRoutes } from "./world/finds";
import { registerHandfulRoutes } from "./world/handfuls";
import { registerLairRoutes } from "./world/lair-routes";
import { registerNearbyRoutes } from "./world/nearby-routes";
import { registerWorldRoutes } from "./world/routes";
import { registerWonderRoutes } from "./world/wonders";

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
  const app = Fastify({
    logger: logger && {
      // Addresses of requests carry where a player is (`?lat=…`): the log must not become a record of their walks.
      serializers: { req: (request) => ({ method: request.method, url: request.url?.split("?")[0] }) },
    },
    // The tunnel or proxy in front of the game runs on the same machine; only it may say who the caller is.
    trustProxy: "loopback",
    rewriteUrl: (request) => withoutApi(request.url ?? "/"),
  });
  app.register(compress, { threshold: 1024, encodings: ["br", "gzip"] });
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
    registerHandfulRoutes(app, pool);
    registerFindRoutes(app, pool);
    registerWonderRoutes(app, pool);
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
    registerGuardRoutes(app, pool, tiles);
    registerPushRoutes(app, pool);
  }

  if (config.webDir) registerWeb(app, config.webDir);

  return app;
}
