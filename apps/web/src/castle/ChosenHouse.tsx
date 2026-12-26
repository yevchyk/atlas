import type { Balances, CastleBuildingsView, DwellingView, EstateView, TroopSources } from "@atlas/shared";
import { useState } from "react";
import { BigCard } from "../battle3d/BigCard";
import type { Roster } from "../battle3d/data";
import { sceneOf } from "../ui/art";
import { Sheet } from "../ui/Sheet";
import { Comers } from "./Comers";
import { type Doings, order, take } from "./doings";
import { HousePanel, type Move } from "./HousePanel";
import { Market } from "./Market";
import { Recruits } from "./Recruits";
import { Swap } from "./Swap";
import type { YardHouse } from "./yard";

/** What the faces of a castle know about it. */
export interface Household {
  view: CastleBuildingsView;
  /** Buildings that send fighters: of the nation, and those that were found. */
  dwellings: readonly DwellingView[];
  estate: EstateView;
  from: TroopSources;
  known: Roster;
  balances: Balances | null;
  busy?: boolean | undefined;
}

/** The chosen house over the menu, and what opens from it: the counter of the market, the heroes, a fighter's card. */
export function ChosenHouse(
  p: Omit<Household, "view"> & {
    /** Without a castle there are only the houses of the nation. */
    view?: CastleBuildingsView;
    house: YardHouse;
    /** Game time, milliseconds. */
    now: number;
    doings: Doings;
    onChoose: (id: string | null) => void;
    /** What the castle is called, and the way to another name. */
    title?: string | undefined;
    onNaming?: (() => void) | undefined;
    move?: Move | undefined;
  },
) {
  const { house, view, known, doings, busy } = p;
  const [inside, setInside] = useState(false);
  /** All places are taken: which house makes room? */
  const [swap, setSwap] = useState(false);
  const [card, setCard] = useState<{ id: string; among: readonly string[] } | null>(null);
  const about = p.from.dwellings.find((d) => d.id === house.id);
  const state = p.dwellings.find((d) => d.id === house.id);
  const weakUntil = view?.siege.debuffUntil ?? null;
  const market = house.id === "market";
  const enters = house.level > 0 && !house.hurt && (market || (!house.fighters && house.heroes > 0));
  return (
    <>
      <HousePanel
        house={house}
        income={view?.income}
        weak={weakUntil !== null && Date.parse(weakUntil) > p.now}
        now={p.now}
        purse={p.balances}
        busy={busy}
        comers={
          about &&
          state && (
            <Comers
              about={about}
              state={state}
              known={known}
              onFighter={(id) => setCard({ id, among: state.stock.map((s) => s.troop) })}
            />
          )
        }
        onOrder={(h, work) => order(h, work, doings)}
        onCancel={(h) => doings.onCancel(h.id)}
        onTake={(h, at) => take(h, at, known, doings)}
        onPlace={(h, stands) => (stands && !h.room ? setSwap(true) : doings.onPlace(h.id, stands))}
        onEnter={enters ? () => setInside(true) : undefined}
        onChoose={p.onChoose}
        title={p.title}
        onNaming={p.onNaming}
        move={p.move}
        onClose={() => p.onChoose(null)}
      />
      {inside && view && (
        <Sheet
          title={house.name}
          art={market && <img className="counter" src={sceneOf("market") ?? ""} alt="" />}
          onClose={() => setInside(false)}
        >
          {market ? (
            <Market market={view.market} balances={p.balances} busy={busy} onTrade={doings.onTrade} />
          ) : (
            <Recruits offers={view.recruits} purse={p.balances} busy={busy} onRecruit={doings.onRecruit} />
          )}
        </Sheet>
      )}
      {swap && (
        <Swap
          house={house}
          dwellings={p.dwellings}
          from={p.from}
          known={known}
          busy={busy}
          onPick={(instead) => {
            setSwap(false);
            doings.onPlace(house.id, true, instead);
          }}
          onClose={() => setSwap(false)}
        />
      )}
      {card && (
        <BigCard {...card} known={known} onTurn={(id) => setCard({ ...card, id })} onClose={() => setCard(null)} />
      )}
    </>
  );
}
