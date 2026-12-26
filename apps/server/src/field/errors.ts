import type { OrderProblem } from "@atlas/battle/field";

/** The game said no. `code` goes to the API as the error code. */
export class FieldError extends Error {
  constructor(
    public readonly code:
      | "unknown_scenario"
      | "too_few_squads"
      | "bad_squad"
      | "not_enough_fighters"
      | "no_nation"
      | "too_many_battles"
      | "leader_busy"
      | "band_away"
      | "not_with_hero"
      | "location_required"
      | "too_far"
      | "already_cleared"
      | "already_there"
      | "other_guard"
      | "own_guard"
      | "guard_full"
      | "enough_today"
      | "no_castle"
      | "own_castle"
      | "no_ground"
      | "bad_fort"
      | "besieged"
      | "siege_refused"
      | "insufficient_resources"
      | "not_found"
      | "forgotten"
      | "finished"
      | "refused",
    message: string,
    /** Why the engine refused an order. */
    public readonly problem?: OrderProblem,
  ) {
    super(message);
  }
}

export const fieldStatusOf: Record<FieldError["code"], number> = {
  unknown_scenario: 404,
  too_few_squads: 400,
  bad_squad: 400,
  not_enough_fighters: 409,
  no_nation: 409,
  too_many_battles: 409,
  leader_busy: 409,
  band_away: 409,
  not_with_hero: 409,
  location_required: 409,
  too_far: 409,
  already_cleared: 409,
  already_there: 409,
  other_guard: 409,
  own_guard: 409,
  guard_full: 409,
  enough_today: 409,
  no_castle: 409,
  own_castle: 409,
  no_ground: 503,
  bad_fort: 400,
  besieged: 409,
  siege_refused: 409,
  insufficient_resources: 409,
  // Somebody else's battle looks the same as one that never was.
  not_found: 404,
  forgotten: 410,
  finished: 409,
  refused: 409,
};
