/** What the player has already learned on the field: hints for beginners go away by themselves. */

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null): void => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // A private window: the hint stays.
  }
};

/** Counts up to `enough`, then the thing is known for good. */
function skill(key: string, enough: number) {
  const count = () => Number(read(key)) || 0;
  return {
    known: () => count() >= enough,
    learn: () => {
      if (count() < enough) write(key, String(count() + 1));
    },
  };
}

/** After so many orders nobody has to be told how to give one. */
export const orderSkill = skill("atlas.orders.given", 12);
/** After so many spells the player finds the good places for them; the game points at none any more. */
export const spellSkill = skill("atlas.spells", 3);
/** After so many calls nobody has to be told that a word makes a squad strike harder. */
export const zealSkill = skill("atlas.zeal", 4);
