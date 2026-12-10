import { type ApiError, type LocationAccepted, locationReportSchema } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import type { Config } from "../config";

/**
 * POST /location — the client reports where the player is.
 * Simulated positions are refused unless the server runs in dev mode.
 * Nothing is stored yet: storage of the current cell arrives with player accounts.
 */
export function registerLocationRoutes(app: FastifyInstance, config: Config): void {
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
    return { accepted: true, lat: report.lat, lng: report.lng, source: report.source };
  });
}
