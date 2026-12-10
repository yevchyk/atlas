import { type ApiError, type LocationAccepted, locationReportSchema } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import type { Config } from "../config";
import type { Pool } from "../db/pool";
import { savePlayerCell } from "../location/store";

/**
 * POST /location — the client reports where the player is.
 * Simulated positions are refused unless the server runs in dev mode.
 * For a logged-in player the server remembers the current cell only (no coordinates, no history).
 */
export function registerLocationRoutes(app: FastifyInstance, config: Config, pool?: Pool): void {
  app.post("/location", async (request, reply): Promise<LocationAccepted | ApiError> => {
    const parsed = locationReportSchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { error: "invalid_location", message: parsed.error.issues.map((i) => i.message).join("; ") };
    }
    const report = parsed.data;
    if (report.source === "simulator" && !config.devMode) {
      reply.code(403);
      return { error: "simulator_disabled", message: "The location simulator is available only in dev mode." };
    }
    const player = (request as { player?: { id: string } | null }).player;
    if (pool && player) await savePlayerCell(pool, player.id, report, report.source);
    return { accepted: true, lat: report.lat, lng: report.lng, source: report.source };
  });
}
