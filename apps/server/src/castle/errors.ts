/** A rule of the game said no. `code` goes to the API as the error code. */
export class CastleError extends Error {
  constructor(
    public readonly code:
      | "location_required"
      | "too_far"
      | "forbidden_zone"
      | "too_close"
      | "site_gone"
      | "castle_exists"
      | "no_castle"
      | "relocate_cooldown"
      | "besieged"
      | "no_nation"
      | "unknown_faction"
      | "no_thing"
      | "no_name"
      | "not_earned"
      | "own_castle"
      | "already_greeted",
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}
