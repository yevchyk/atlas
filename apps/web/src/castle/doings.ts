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
  /** To a place in the castle, there `instead` of another one, or to the archive. */
  onPlace: (dwelling: string, stands: boolean, instead?: string) => void;
  onRecruit: (creature: string) => void;
  onCollect: () => void;
  onTrade: (trade: { give: ResourceId; amount: number; take: ResourceId }) => void;
}

/** Orders the work a house offers now. */
export function order(h: YardHouse, work: Work, to: Pick<Doings, "onBuild" | "onRepair" | "onRaise">): void {
  if (work.what === "repair") to.onRepair(h.id);
  else if (h.fighters) to.onRaise(h.id, work.level);
  else to.onBuild(h.id);
}

/** Takes what lies ready in a house. It flies from `at` to where it is kept: gold to the purse, fighters to the army. */
export function take(h: YardHouse, at: Element, known: Roster, to: Pick<Doings, "onCollect" | "onTake">): void {
  if (h.gold > 0) {
    sound.play("coins", { volume: 0.7 });
    fly(at, document.querySelector('.ui-wallet [data-goods="gold"]'), Array(9).fill(signOf("res-gold") ?? ""));
    to.onCollect();
  } else if (h.men.length > 0) {
    welcome([h], at, known);
    to.onTake(h.id);
  }
}

/** Fighters leave their houses: faces fly from `at` to the camp, or to its sign in the menu. */
export function welcome(houses: readonly YardHouse[], at: Element, known: Roster): void {
  sound.play("order", { volume: 0.8 });
  // Everybody shows a face, but ten of them are already a crowd.
  const men = houses.flatMap((h) => h.men);
  const each = Math.max(1, Math.min(6, Math.ceil(10 / Math.max(1, men.length))));
  const faces = men.flatMap((m) => Array(Math.min(each, m.n)).fill(known.portraits[m.troop] ?? "") as string[]);
  const to = document.querySelector(".cp-rows") ?? document.querySelector('.ui-nav [data-place="army"]');
  fly(at, to, faces.filter(Boolean).slice(0, 10));
}
