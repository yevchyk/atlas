import type {
  Army,
  Balances,
  BandView,
  Bestiary as Beasts,
  DwellingView,
  EstateView,
  FallenBand,
  Places,
  PlayerNation,
  SlotSquad,
  TroopSources,
} from "@atlas/shared";
import { emptyBalances } from "@atlas/shared";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChosenHouse } from "../castle/ChosenHouse";
import { type Doings, welcome } from "../castle/doings";
import { byUrgency, menAt, nationHouses } from "../castle/yard";
import { Estate } from "../estate/Estate";
import {
  blueprintHere,
  lookHere,
  placeHouse,
  raiseHere,
  type Settled,
  takeHere,
  visitHere,
  wondersHere,
} from "../estate/here";
import { Wonders } from "../estate/Wonders";
import { Tabs } from "../ui/Tabs";
import { Bestiary } from "./Bestiary";
import { BigCard } from "./BigCard";
import { Camp } from "./Camp";
import { loadFighters, type Roster, sources } from "./data";
import { Nations } from "./Nations";
import { sampleBands, sampleFallen, sampleLeaders } from "./sample";
import { type Camped, placeHere, releaseHere, standingsHere } from "./slots/here";
import type { Standings } from "./slots/SlotBoard";

/** The older one had no archive. */
const storageKey = "atlas.barracks.2";
const hour = 3_600_000;

/** Fighters at home, by troop, and where they stand; what is built and known. */
interface Saved extends Settled {
  holdings: Camped["holdings"];
  /** Time skipped for the try-out, milliseconds. */
  ahead: number;
}

/** Nothing costs anything here. */
const free = emptyBalances();

const blank: Saved = {
  nation: "volnytsia",
  cards: [],
  army: {},
  built: {},
  hall: 1,
  wonders: [],
  holdings: {},
  ahead: 0,
};

function load(key: string, start: Partial<Saved>): Saved {
  try {
    return { ...blank, ...start, ...(JSON.parse(localStorage.getItem(key) ?? "{}") as Partial<Saved>) };
  } catch {
    return { ...blank, ...start };
  }
}

interface BarracksProps {
  known: Roster;
  from: TroopSources;
  nation: PlayerNation | null;
  /** The nation can still be changed. */
  canChange: boolean;
  /** Nameless fighters at home. */
  army: Army;
  /** Who can lead, the captain first, and who stands where. */
  standings: Standings;
  dwellings: readonly DwellingView[];
  estate: EstateView;
  /** Squads with a name, and those that are no more. */
  bands: readonly BandView[];
  fallen: readonly FallenBand[];
  /** Whom the player has met; everybody is known where it is not said. */
  met?: Beasts;
  /** What is open first. */
  tab?: string | undefined;
  onPlaces: (places: Places) => void;
  /** A squad goes for good. */
  onRelease: (squad: SlotSquad & { holder: string }) => void;
  onBreakUp?: (id: string) => void;
  /** A request is on its way. */
  busy?: boolean;
  /** What the player has: prices out of reach are marked. */
  purse: Balances | null;
  /** Under the buildings. */
  tool?: ReactNode;
  /** Real places that give a building. */
  wonders: ReactNode;
  /** Where heroes are appointed and let go. */
  heroes?: ReactNode;
  onNation: (nation: PlayerNation) => void;
  onRaise: (id: string, level: number) => void;
  /** Takes everybody who waits in these buildings. */
  onTake: (ids: readonly string[]) => void;
  /** To the archive or back, there `instead` of another one. */
  onPlace: (id: string, stands: boolean, instead?: string) => void;
  onBlueprint: (troop: string) => void;
  onBattles: () => void;
}

const pages = { squads: "Загони", buildings: "Будівлі", wonders: "Місця", beasts: "Бестіарій" } as const;
type Page = keyof typeof pages;
const none = () => undefined;

/**
 * The army of a player: the camp, the buildings that send fighters to it, and everybody met on the map. The one key
 * under the thumb takes those who have come, and leads to battles when nobody waits.
 */
export function BarracksView(p: BarracksProps) {
  const { known, from } = p;
  /** The card on the whole screen and those it lies among. */
  const [open, setOpen] = useState<{ id: string; among: readonly string[] } | null>(null);
  const wanted: Page = p.tab && p.tab in pages ? (p.tab as Page) : "squads";
  const [page, setPage] = useState<Page>(wanted);
  // A link to another page of the army works from the army too.
  useEffect(() => setPage(wanted), [wanted]);
  const houses = useMemo(
    () => byUrgency(nationHouses({ dwellings: p.dwellings, estate: p.estate, from, known, purse: p.purse })),
    [p.dwellings, p.estate, from, known, p.purse],
  );
  /** The building whose panel is open. */
  const [chosen, setChosen] = useState<string | null>(null);
  const house = page === "buildings" ? houses.find((h) => h.id === chosen) : undefined;
  const root = useRef<HTMLDivElement>(null);
  const [choosing, setChoosing] = useState(false);
  if (p.nation === null || choosing) {
    return (
      <Nations
        known={known}
        busy={p.busy}
        now={p.nation}
        onPick={(nation) => {
          setChoosing(false);
          if (nation !== p.nation) p.onNation(nation);
        }}
      />
    );
  }
  /** Fighters who have come to the buildings and wait to be taken. */
  const waiting = houses.reduce((sum, h) => sum + menAt(h), 0);
  const doings: Doings = {
    onRaise: p.onRaise,
    onTake: (id) => p.onTake([id]),
    onPlace: p.onPlace,
    onBuild: none,
    onCancel: none,
    onRepair: none,
    onRecruit: none,
    onCollect: none,
    onTrade: none,
  };
  const go = (to: Page) => {
    setChosen(null);
    setPage(to);
  };
  const empty = p.bands.length === 0 && Object.values(p.army).every((n) => n === 0);
  return (
    <>
      <Tabs label="Військо" tabs={pages} at={page} badges={{ buildings: waiting }} onGo={go} />
      <div className="fb-hall-body" key={page}>
        {page === "squads" && (
          <Camp
            known={known}
            nation={p.nation}
            army={p.army}
            standings={p.standings}
            bands={p.bands}
            fallen={p.fallen}
            busy={p.busy}
            heroes={p.heroes}
            onOpen={(id, among) => setOpen({ id, among })}
            onPlaces={p.onPlaces}
            onRelease={p.onRelease}
            onBreakUp={p.onBreakUp}
            onOther={p.canChange ? () => setChoosing(true) : undefined}
          />
        )}
        {page === "buildings" && (
          <div ref={root} className={`yl ${house ? "asked" : ""}`}>
            <Estate
              houses={houses}
              estate={p.estate}
              chosen={chosen}
              known={known}
              now={Date.now()}
              purse={p.purse}
              busy={p.busy}
              doings={doings}
              onChoose={setChosen}
              onBlueprint={p.onBlueprint}
              nameOf={(id) => from.dwellings.find((d) => d.id === id)?.name ?? id}
            />
            {p.tool}
            {/* Over the page, not at the end of a long list. */}
            {house &&
              createPortal(
                <div className="yl-over">
                  <ChosenHouse
                    key={house.id}
                    house={house}
                    dwellings={p.dwellings}
                    estate={p.estate}
                    from={from}
                    known={known}
                    balances={p.purse}
                    busy={p.busy}
                    now={Date.now()}
                    doings={doings}
                    onChoose={setChosen}
                  />
                </div>,
                root.current?.closest(".fb-hall") ?? document.body,
              )}
          </div>
        )}
        {page === "wonders" && p.wonders}
        {page === "beasts" && (
          <Bestiary known={known} wilds={from.wilds} met={p.met} onOpen={(id, among) => setOpen({ id, among })} />
        )}
      </div>
      {(page === "squads" || (page === "buildings" && waiting > 0)) && (
        <footer className="cp-keys">
          {waiting > 0 ? (
            <button
              type="button"
              className="fb-main wide"
              disabled={p.busy}
              onClick={(e) => {
                const full = houses.filter((h) => h.men.length > 0);
                welcome(full, e.currentTarget, known);
                p.onTake(full.map((h) => h.id));
              }}
            >
              Забрати бійців
              <span className="cp-more">+{waiting}</span>
            </button>
          ) : empty ? (
            <button type="button" className="fb-main wide" onClick={() => go("buildings")}>
              До будівель
            </button>
          ) : (
            <button type="button" className="fb-main wide" onClick={p.onBattles}>
              До битв
            </button>
          )}
        </footer>
      )}
      {open && (
        <BigCard {...open} known={known} onTurn={(id) => setOpen({ ...open, id })} onClose={() => setOpen(null)} />
      )}
    </>
  );
}

/** A try-out of the barracks on this device: the Lab and the demo. Buildings cost nothing here. */
export function Barracks({
  known,
  onBattles,
  start,
  tab,
}: {
  known: Roster;
  onBattles: () => void;
  /** Something to begin with, kept apart from the usual try-out. */
  start?: Partial<Settled> & { name: string };
  tab?: string;
}) {
  const key = start ? `${storageKey}.${start.name}` : storageKey;
  const [state, setState] = useState<Saved>(() => load(key, start ?? {}));
  const [clock, setClock] = useState(() => Date.now());
  const now = clock + state.ahead;
  useEffect(() => {
    const t = setInterval(() => setClock(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {
      // A private window keeps nothing; the screen still works until it is closed.
    }
  }, [key, state]);

  const from = useMemo(() => sources(loadFighters()), []);
  const { army, holdings } = state;
  const bands = sampleBands[state.nation];
  const about = useMemo(
    () => ({ known, leaders: sampleLeaders(state.nation), bands: sampleBands[state.nation], barracks: 0 }),
    [known, state.nation],
  );
  const standings = useMemo(() => standingsHere({ army, holdings }, about), [army, holdings, about]);
  const camp = (next: Camped) => setState((s) => ({ ...s, ...next }));

  return (
    <BarracksView
      known={known}
      from={from}
      nation={state.nation}
      canChange
      army={army}
      standings={standings}
      purse={free}
      {...lookHere(state, from, now)}
      tab={tab}
      bands={bands}
      fallen={sampleFallen}
      tool={
        <button
          type="button"
          className="fb-quiet"
          onClick={() => setState((s) => ({ ...s, ahead: s.ahead + 6 * hour }))}
        >
          Проба: +6 годин
        </button>
      }
      wonders={
        <Wonders
          view={wondersHere(state, from)}
          here={null}
          from={from}
          known={known}
          onVisit={(id) => setState((s) => visitHere(s, id, from, now))}
        />
      }
      onPlaces={(places) => camp(placeHere({ army, holdings }, places, about))}
      onRelease={(squad) => camp(releaseHere({ army, holdings }, squad, about))}
      onNation={(nation) => setState((s) => ({ ...s, nation }))}
      onRaise={(id) => setState((s) => raiseHere(s, id, from, now))}
      onTake={(ids) => setState((s) => ids.reduce((next, id) => takeHere(next, id, from, now), s))}
      onPlace={(id, stands, instead) => setState((s) => placeHouse(s, id, stands, now, instead))}
      onBlueprint={(troop) => setState((s) => blueprintHere(s, troop, from))}
      onBattles={onBattles}
    />
  );
}
