import cookie from "@fastify/cookie";
import Fastify, { type FastifyInstance } from "fastify";
import { registerAuthRoutes } from "./auth/routes";
import { registerBattleRoutes } from "./battles/routes";
import { registerCardRoutes } from "./cards/routes";
import { registerCastleRoutes } from "./castle/routes";
import type { Config } from "./config";
import type { Pool } from "./db/pool";
import { registerWalletRoutes } from "./economy/routes";
import { registerTradeRoutes } from "./economy/trade-routes";
import { registerFeedbackRoutes } from "./feedback/routes";
import { registerHeroRoutes } from "./heroes/routes";
import { registerOutpostRoutes } from "./outposts/routes";
import { registerLocationRoutes } from "./routes/location";
import { registerArtRoutes } from "./ugc/art-routes";
import { registerPlayerCreatureRoutes } from "./ugc/creature-routes";
import { createPlayerCreature, refreshPlayerCreatures } from "./ugc/creatures";
import { createContentFilter } from "./ugc/filter";
import { registerModerationRoutes } from "./ugc/moderation-routes";
import { registerReportRoutes } from "./ugc/report-routes";
import { registerSeasonRoutes } from "./ugc/season-routes";
import { type ArtStorage, diskArtStorage } from "./ugc/storage";
import { registerSubmissionRoutes } from "./ugc/submission-routes";
import { registerLairRoutes } from "./world/lair-routes";
import { registerNearbyRoutes } from "./world/nearby-routes";
import { registerWorldRoutes } from "./world/routes";

export interface AppOptions {
  config: Config;
  /** Database pool. Routes that need the database are registered only when it is given. */
  pool?: Pool;
  logger?: boolean;
  /** Where uploaded card art is kept. Defaults to a folder on disk (config.uploadDir). */
  artStorage?: ArtStorage;
}

/** Builds the HTTP app without listening, so tests can call it with app.inject(). */
export function buildApp({ config, pool, logger = false, artStorage }: AppOptions): FastifyInstance {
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
    registerWalletRoutes(app, config, pool);
    registerOutpostRoutes(app, config, pool);
    registerTradeRoutes(app, config, pool);
    registerCardRoutes(app, config, pool);
    registerLairRoutes(app, config, pool);
    registerBattleRoutes(app, pool);
    registerCastleRoutes(app, pool);
    registerHeroRoutes(app, pool);
    registerFeedbackRoutes(app, pool);
    registerArtRoutes(app, pool, artStorage ?? diskArtStorage(config.uploadDir));
    registerSubmissionRoutes(app, pool, createContentFilter(config.contentFilter));
    registerModerationRoutes(
      app,
      pool,
      async (client, approved) => {
        await createPlayerCreature(client, approved);
      },
      () => refreshPlayerCreatures(pool),
    );
    registerPlayerCreatureRoutes(app, pool);
    registerReportRoutes(app, pool);
    registerSeasonRoutes(app, pool);
  }

  return app;
}
