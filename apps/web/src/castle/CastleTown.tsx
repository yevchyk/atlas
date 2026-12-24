import type {
  Balances,
  BuildingStatus,
  CastleBuildingsView,
  DwellingView,
  PlayerNation,
  ResourceId,
  TroopSources,
} from "@atlas/shared";
import { useMemo, useState } from "react";
import { BigCard } from "../battle3d/BigCard";
import { DwellingSheet, readyIn } from "../battle3d/DwellingSheet";
import type { Roster } from "../battle3d/data";
import { plotOf } from "../town3d/plan";
import { type TownHouse, TownView } from "../town3d/TownView";
import { ResourceIcon } from "../ui/Resource";
import { BuildingSheet, duration, shareDone } from "./BuildingSheet";
import { useNow } from "./CastleScreen";
import { Market } from "./Market";
import { Recruits, Treasury } from "./parts";

/** Gold calls for its owner when this much of the treasury is full. */
const callsAt = 0.25;

/** The purse holds this much now. While it is not known yet, nothing is promised. */
const affords = (purse: Balances | null, cost: Partial<Record<ResourceId, number>> | null | undefined): boolean =>
  !!purse && !!cost && Object.entries(cost).every(([id, n]) => (purse[id as ResourceId] ?? 0) >= (n ?? 0));

const houseOf = (b: BuildingStatus, now: number, purse: Balances | null): TownHouse => {
  const c = b.construction;
  return {
    id: b.id,
    name: b.name,
    level: b.level,
    most: b.maxLevel,
    works: c ? { from: Date.parse(c.startedAt), until: Date.parse(c.finishesAt) } : null,
    hurt: b.damaged ?? false,
    note: b.damaged ? "пошкоджена" : c ? duration(Date.parse(c.finishesAt) - now) : null,
    part: c ? shareDone(c, now) : null,
    can: b.problem === null && affords(purse, b.next?.cost),
  };
};

export interface CastleTownProps {
  /** Whose castle it is; the town remembers what was seen here. */
  name: string;
  nation: PlayerNation;
  view: CastleBuildingsView;
  /** Client time when `view` came from the server. */
  receivedAt: number;
  /** Buildings of the nation that send fighters. */
  dwellings: readonly DwellingView[];
  from: TroopSources;
  known: Roster;
  balances: Balances | null;
  busy?: boolean;
  message?: string | null;
  /** How often the labels count, milliseconds. */
  every?: number;
  /** How many times faster than the clock the game goes: only a try-out hurries. */
  speed?: number;
  onBuild: (building: string) => void;
  onCancel: (building: string) => void;
  onRepair: (building: string) => void;
  onRaise: (dwelling: string, level: number) => void;
  onTake: (dwelling: string) => void;
  onRecruit: (creature: string) => void;
  onCollect: () => void;
  onTrade: (trade: { give: ResourceId; amount: number; take: ResourceId }) => void;
  onWalls?: () => void;
  onList?: () => void;
  onFail?: () => void;
}

/** The household of a castle as a town in 3D: a touch on a building opens what it can do. Pure view; actions go up. */
export function CastleTown(p: CastleTownProps) {
  const { view, dwellings, from, known, balances, speed = 1 } = p;
  const clock = useNow(p.every ?? 1000);
  const start = Date.parse(view.now);
  const now = start + (clock - p.receivedAt) * speed;
  const [chosen, setChosen] = useState<string | null>(null);
  const [card, setCard] = useState<{ id: string; among: readonly string[] } | null>(null);

  const houses = useMemo((): TownHouse[] => {
    const own = view.buildings.map((b): TownHouse => {
      const house = houseOf(b, now, balances);
      const waiting = plotOf[b.id] === "guest" ? view.recruits.reduce((sum, r) => sum + r.available, 0) : 0;
      return waiting > 0 ? { ...house, ready: waiting } : house;
    });
    const nation = dwellings.flatMap((d): TownHouse[] => {
      const about = from.dwellings.find((x) => x.id === d.id);
      if (!about) return [];
      const ready = readyIn(d);
      return [
        {
          id: d.id,
          name: about.name,
          level: d.level,
          most: about.cost.length,
          works: null,
          hurt: false,
          note: d.open ? null : "потрібне креслення",
          can: d.open && affords(balances, d.cost),
          ready,
        },
      ];
    });
    return [...own, ...nation];
  }, [view, dwellings, from, now, balances]);

  const building = view.buildings.find((b) => b.id === chosen);
  const about = from.dwellings.find((d) => d.id === chosen);
  const state = dwellings.find((d) => d.id === chosen);
  const [gold, cap] = [view.income.ready.gold ?? 0, view.income.caps.gold ?? 0];
  const close = () => setChosen(null);
  const nameOf = (id: string) => view.buildings.find((b) => b.id === id)?.name ?? id;

  return (
    <>
      <TownView
        name={p.name}
        nation={p.nation}
        houses={houses}
        now={() => start + (Date.now() - p.receivedAt) * speed}
        chosen={chosen}
        onChoose={setChosen}
        onWalls={p.onWalls}
        onList={p.onList}
        onFail={p.onFail}
        quick={
          cap > 0 &&
          gold / cap >= callsAt &&
          !chosen && (
            <button type="button" className="fb-main" disabled={p.busy} onClick={p.onCollect}>
              <ResourceIcon id="gold" />
              Забрати {gold}
            </button>
          )
        }
      >
        {building && (
          <BuildingSheet
            key={building.id}
            building={building}
            now={now}
            nameOf={nameOf}
            busy={p.busy}
            purse={p.balances}
            onBuild={p.onBuild}
            onCancel={p.onCancel}
            onRepair={p.onRepair}
            onClose={close}
          >
            {building.id === "town-hall" && (
              <Treasury income={view.income} now={now} busy={p.busy} onCollect={p.onCollect} />
            )}
            {building.id === "market" && view.market.rate > 0 && (
              <Market market={view.market} balances={p.balances} busy={p.busy} onTrade={p.onTrade} />
            )}
            {plotOf[building.id] === "guest" && building.level > 0 && view.recruits.length > 0 && (
              <Recruits offers={view.recruits} busy={p.busy} onRecruit={p.onRecruit} />
            )}
          </BuildingSheet>
        )}
        {about && state && (
          <DwellingSheet
            key={about.id}
            about={about}
            state={state}
            known={known}
            busy={p.busy}
            purse={p.balances}
            onRaise={p.onRaise}
            onTake={p.onTake}
            onFighter={(id) => setCard({ id, among: about.fighters.map((f) => f.troop) })}
            onClose={close}
          />
        )}
        {p.message && (
          <p className="town-said ui-panel" role="status">
            {p.message}
          </p>
        )}
      </TownView>
      {card && (
        <BigCard {...card} known={known} onTurn={(id) => setCard({ ...card, id })} onClose={() => setCard(null)} />
      )}
    </>
  );
}
