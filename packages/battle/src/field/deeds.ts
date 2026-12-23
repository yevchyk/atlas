import type { Deeds, SquadTale, Troop } from "@atlas/shared";
import { fightersOf } from "./engine";
import type { Squad } from "./types";

/** What a battle was for a squad, once it is over: the ground for names, ranks, traits and scars. */
export function taleOf(s: Squad, troop: Troop, end: { won: boolean; returnShare: number }): SquadTale {
  const sent = Math.ceil(s.maxHp / (troop.hp * 100));
  const alive = s.status === "dead" ? 0 : Math.min(sent, fightersOf(s, troop));
  const stood = s.status === "line";
  const { deeds: d } = s;
  const deeds: Deeds = {
    bridge: d?.bridge ?? 0,
    breaches: d?.breaches ?? 0,
    monsters: d?.monsters ?? 0,
    charges: d?.charges ?? 0,
    shot: d?.shot ?? 0,
    flank: d?.flank ?? 0,
    // Whoever ran after all has nothing to be proud of.
    strain: d && stood ? 100 - Math.floor(d.lowest / 100) : 0,
    losses: stood ? Math.floor(((sent - alive) * 100) / sent) : 0,
  };
  return {
    sent,
    alive,
    back: alive + Math.floor(((sent - alive) * end.returnShare) / 100),
    kills: s.kills,
    won: end.won,
    deeds,
  };
}
