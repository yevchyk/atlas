/** The last tick of a battle this device has shown: everything later happened while the player was away. */
const key = (battle: string) => `atlas.field.${battle}`;

export function seenTick(battle: string): number {
  try {
    return Number(localStorage.getItem(key(battle)) ?? 0) || 0;
  } catch {
    return 0;
  }
}

/** Null forgets the battle: it is over. */
export function setSeenTick(battle: string, tick: number | null): void {
  try {
    if (tick === null) localStorage.removeItem(key(battle));
    else localStorage.setItem(key(battle), String(tick));
  } catch {
    // Without storage the player hears the whole story again, nothing worse.
  }
}
