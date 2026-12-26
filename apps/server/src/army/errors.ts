/** The game said no. `code` goes to the API as the error code. */
export class ArmyError extends Error {
  constructor(
    public readonly code:
      | "no_nation"
      | "nation_settled"
      | "unknown_dwelling"
      | "needs_card"
      | "max_level"
      | "not_built"
      | "insufficient_resources"
      | "location_required"
      | "too_far"
      | "nobody_here"
      | "rest"
      | "reserved_id"
      | "unknown_troop"
      | "not_found"
      | "no_room"
      | "no_place"
      | "archived"
      | "known"
      | "too_few"
      | "not_there",
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const armyStatusOf: Record<ArmyError["code"], number> = {
  no_nation: 409,
  nation_settled: 409,
  unknown_dwelling: 404,
  needs_card: 403,
  max_level: 409,
  not_built: 409,
  insufficient_resources: 409,
  location_required: 409,
  too_far: 403,
  nobody_here: 409,
  rest: 409,
  reserved_id: 409,
  unknown_troop: 400,
  not_found: 404,
  no_room: 409,
  no_place: 409,
  archived: 409,
  known: 409,
  too_few: 409,
  not_there: 409,
};
