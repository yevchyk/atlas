import type { ResourceId } from "@atlas/shared";

interface Wish {
  /** A battle of the table. */
  scenario: string | null;
  /** The page to come back to once a nation is chosen. */
  back: string | null;
  /** What a house lacks: the map shows the closest place that has it. */
  find: readonly ResourceId[] | null;
  /** A sight they have just fought for: the map shows who stands there now. */
  sight: string | null;
}
/** What the next page should begin with. */
export const wish: Wish = { scenario: null, back: null, find: null, sight: null };
