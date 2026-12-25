import type { ResourceId } from "@atlas/shared";
import type { Roster } from "../battle3d/data";
import { sound } from "../sound/player";
import { signOf } from "../ui/art";
import { fly } from "../ui/fly";
import type { Work, YardHouse } from "./yard";

/** Everything that can be asked of a castle, whether from its town or from its ledger. */
export interface Doings {
  onBuild: (building: string) => void;
  onCancel: (building: string) => void;
  onRepair: (building: string) => void;
  onRaise: (dwelling: string, level: number) => void;
  onTake: (dwelling: string) => void;
  onRecruit: (creature: string) => void;
  onCollect: () => void;
  onTrade: (trade: { give: ResourceId; amount: number; take: ResourceId }) => void;
}

/** Orders the work a house offers now. */
export function order(h: YardHouse, work: Work, to: Doings): void {
  if (work.what === "repair") to.onRepair(h.id);
  else if (h.fighters) to.onRaise(h.id, work.level);
  else to.onBuild(h.id);
}

/** Takes what lies ready in a house. It flies from `at` to where it is kept: gold to the purse, fighters to the army. */
export function take(h: YardHouse, at: Element, known: Roster, to: Doings): void {
  if (h.gold > 0) {
    sound.play("coins", { volume: 0.7 });
    fly(at, document.querySelector('.ui-wallet [data-goods="gold"]'), Array(9).fill(signOf("res-gold") ?? ""));
    to.onCollect();
  } else if (h.men.length > 0) {
    sound.play("order", { volume: 0.8 });
    // Everybody shows a face, but ten of them are already a crowd.
    const faces = h.men.flatMap((m) => Array(Math.min(6, m.n)).fill(known.portraits[m.troop] ?? "") as string[]);
    fly(at, document.querySelector('.ui-nav [data-place="army"]'), faces.filter(Boolean).slice(0, 10));
    to.onTake(h.id);
  }
}
