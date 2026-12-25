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

const tactic = "atlas.tactic";
/** How the squads behave until they are told: whoever has chosen it once does not have to again. */
export const habit = {
  get: () => read(tactic),
  set: (to: string) => write(tactic, to),
};

/** Counts up to `enough`, then the thing is known for good. */
function skill(key: string, enough: number) {
  const count = () => Number(read(key)) || 0;
  return {
    count,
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
/** Whoever has answered so many calls of the squads sees by themselves whom to send: the squads call less often. */
export const callSkill = skill("atlas.calls", 24);
/** In so many battles after the first one the captain asks before the armies meet. */
export const leadSkill = skill("atlas.led", 3);
/** After so many things taken from the circle on the map it needs no words around it. */
export const circleSkill = skill("atlas.circle", 6);
/** After so many calls nobody has to be told that a word makes a squad strike harder. */
export const zealSkill = skill("atlas.zeal", 4);
