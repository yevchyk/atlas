import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";

/** The web app calls the server under this path, in development through the proxy of Vite. */
const API = "/api";

/** `/api/me` is `/me` for the routes, so one process can give out both the pages and the data. */
export function withoutApi(url: string): string {
  if (!/^\/api(?=[/?]|$)/.test(url)) return url;
  const rest = url.slice(API.length);
  return rest.startsWith("/") ? rest : `/${rest}`;
}

/**
 * Gives out the built web app (apps/web/dist). Files under assets/ carry a hash in their names and never change;
 * everything else, the page itself first of all, is asked about every time, so an update reaches everybody at once.
 */
export function registerWeb(app: FastifyInstance, webDir: string): void {
  const root = resolve(webDir);
  if (!existsSync(join(root, "index.html"))) {
    throw new Error(`no web build in ${root}: run \`pnpm --filter @atlas/web build\` first`);
  }
  app.register(fastifyStatic, {
    root,
    // Looked up on every request, not once at the start: a new build under a running server must not leave
    // players with a page whose files "do not exist".
    wildcard: true,
    // Compressed once at build time: apps/web/scripts/compress.mjs.
    preCompressed: true,
    cacheControl: false,
    setHeaders: (reply, path) => {
      const forever = path.includes("/assets/") || path.includes("\\assets\\");
      reply.header("cache-control", forever ? "public, max-age=31536000, immutable" : "no-cache");
    },
  });
  app.addHook("onSend", async (_request, reply) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("x-frame-options", "DENY");
    reply.header("referrer-policy", "strict-origin-when-cross-origin");
    reply.header("permissions-policy", "geolocation=(self), camera=(), microphone=()");
  });
}
