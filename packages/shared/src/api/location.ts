import { z } from "zod";
import { latLngSchema } from "../geo/geo";

/** Where a position came from. `simulator` is accepted only when the server runs with ATLAS_DEV_MODE=true. */
export const locationSourceSchema = z.enum(["gps", "simulator"]);
export type LocationSource = z.infer<typeof locationSourceSchema>;

export const locationReportSchema = latLngSchema.extend({
  /** Horizontal accuracy in meters, as reported by the device. */
  accuracy: z.number().min(0).max(10_000).optional(),
  source: locationSourceSchema,
});
export type LocationReport = z.infer<typeof locationReportSchema>;

export interface LocationAccepted {
  accepted: true;
  lat: number;
  lng: number;
  source: LocationSource;
}

export interface ApiError {
  error: string;
  message: string;
}
