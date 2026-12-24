import { type ZodTypeAny, z } from "zod";

/**
 * A number that came as text, as in a query string. Nothing, null, true and [1] are mistakes of the caller and
 * are refused; `z.coerce.number()` would read them as 0 and 1, and an empty position as a point in the ocean.
 */
export const numeric = <T extends ZodTypeAny>(schema: T) =>
  z.preprocess((value) => (typeof value === "string" && value.trim() !== "" ? Number(value) : value), schema);

/** `lat` and `lng` of a request, in degrees. */
export const pointFields = {
  lat: numeric(z.number().min(-90).max(90)),
  lng: numeric(z.number().min(-180).max(180)),
};
