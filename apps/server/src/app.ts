import Fastify, { type FastifyInstance } from "fastify";
import type { Config } from "./config";
import { registerLocationRoutes } from "./routes/location";

export interface AppOptions {
  config: Config;
  logger?: boolean;
}

/** Builds the HTTP app without listening, so tests can call it with app.inject(). */
export function buildApp({ config, logger = false }: AppOptions): FastifyInstance {
  const app = Fastify({ logger });

  app.get("/health", async () => ({
    status: "ok",
    devMode: config.devMode,
  }));

  registerLocationRoutes(app, config);

  return app;
}
