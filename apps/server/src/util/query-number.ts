import { z } from "zod";

/**
 * A number read from a query string. Query values are always text, so they must be coerced, but
 * `z.coerce.number()` alone turns "" (and "   ") into 0: `?lat=&lng=` would become the point 0,0.
 * This refuses empty values and anything that is not a finite number, then checks `schema`.
 */
export function queryNumber<T extends z.ZodTypeAny>(schema: T) {
  return z.string().trim().min(1).pipe(z.coerce.number().finite()).pipe(schema);
}
