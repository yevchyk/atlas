import {
  arrange,
  type Balances,
  type Building,
  buildingSchema,
  buildingStatuses,
  type CastleBuildingsView,
  type Construction,
  type DecorView,
  dwellingCost,
  estateView,
  housesView,
  marketQuote,
  newDwelling,
  type OwnHouse,
  type PlayerNation,
  type ResourceId,
  raiseDwelling,
  settleConstruction,
  takeFromDwelling,
  wakeDwelling,
} from "@atlas/shared";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import buildingsJson from "../../../../content/buildings.json";
import rulesJson from "../../../../content/castle/rules.json";
import { estateRules, roster, sources } from "../battle3d/data";
import { CastleTown } from "./CastleTown";
import { inviteTo } from "./invite";
import { decorRules } from "./shelf";

const all: Building[] = buildingsJson.map((b) => buildingSchema.parse(b));
const day = 86_400_000;
/** The clock of the try-out: a minute of the game in a second. */
const speed = 60;
/** Even a great work takes no longer than this, minutes of the game. */
const longest = 40;

const starts = {
  hamlet: { "town-hall": 1, masonry: 1, barracks: 1 },
  town: { "town-hall": 2, masonry: 2, barracks: 2, storage: 1, market: 1, infirmary: 1 },
  city: {
    "town-hall": 3,
    masonry: 3,
    barracks: 4,
    storage: 3,
    market: 3,
    infirmary: 2,
    "grove-dwelling-1": 2,
    "iron-workshop-1": 2,
  },
} as const satisfies Record<string, Record<string, number>>;
export type SampleStart = keyof typeof starts;
export const startNames: Record<SampleStart, string> = { hamlet: "Селище", town: "Містечко", city: "Місто" };
const dwellingStart: Record<SampleStart, readonly number[]> = {
  hamlet: [0, 0, 0, 0],
  town: [2, 1, 0, 1],
  city: [3, 3, 3, 3],
};

interface State {
  levels: Record<string, number>;
  queue: Construction[];
  dwellings: Record<string, OwnHouse>;
  balances: Balances;
  /** Moments of the game. */
  taken: number;
}

/**
 * A town to play with on this device: the real buildings and prices, no server, and a clock that runs sixty
 * times faster. The Lab and the demo page show it.
 */
export function SampleTown({
  nation,
  start,
  top,
}: {
  nation: PlayerNation;
  start: SampleStart;
  /** What the page shows above the town: usually the purse. */
  top?: (balances: Balances) => ReactNode;
}) {
  const known = useMemo(() => roster([], []), []);
  const from = useMemo(() => sources([]), []);
  const mine = useMemo(() => from.dwellings.filter((d) => d.nation === nation), [from, nation]);
  const [born] = useState(() => Date.now());
  const game = useCallback(() => born + (Date.now() - born) * speed, [born]);
  const [state, setState] = useState<State>(() => ({
    levels: { ...starts[start] },
    queue: [],
    dwellings: Object.fromEntries(
      mine.flatMap((d, i) => {
        const level = Math.min(dwellingStart[start][i] ?? 0, d.cost.length);
        const since = Object.fromEntries(d.fighters.map((f) => [f.troop, born - day * (0.4 + i * 0.3)]));
        return level > 0 ? [[d.id, { level, since, archivedAt: null }]] : [];
      }),
    ),
    balances: { gold: 37_400, wood: 367, ore: 385, mercury: 9, sulfur: 4, crystal: 22, gems: 12 },
    taken: born - day * 0.8,
  }));
  // Here everything has been earned, except for one thing: so that an unearned one can be seen too.
  const [title, setTitle] = useState("Вишневий Хутір");
  const [decor, setDecor] = useState<DecorView>(() => ({
    places: Array.from({ length: decorRules.places }, () => null),
    things: Object.fromEntries(
      decorRules.things.map(({ id, for: deed }) => [
        id,
        "shelf" in deed && deed.shelf === "witch" ? { have: 2, of: 4 } : { have: 1, of: 1 },
      ]),
    ),
    guests: [
      { name: "Соломія", at: new Date().toISOString(), present: "loaf", stood: null, castle: null },
      {
        name: "Павло",
        at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
        present: null,
        stood: true,
        castle: null,
      },
    ],
  }));
  const [message, setMessage] = useState<string | null>(null);
  const [beat, setBeat] = useState(() => Date.now());

  // A finished work becomes a level: looked at twice a second, as the server would on the next question.
  useEffect(() => {
    const t = setInterval(() => {
      setState((s) => {
        const next = settleConstruction(s.levels, s.queue, game());
        return next.finished.length > 0 ? { ...s, levels: next.levels, queue: next.running } : s;
      });
    }, 500);
    const slow = setInterval(() => setBeat(Date.now()), 5000);
    return () => {
      clearInterval(t);
      clearInterval(slow);
    };
  }, [game]);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(t);
  }, [message]);

  const pay = (balances: Balances, cost: Partial<Record<ResourceId, number>>, sign: 1 | -1): Balances | null => {
    const next = { ...balances };
    for (const [id, n] of Object.entries(cost) as Array<[ResourceId, number]>) next[id] += sign * n;
    return Object.values(next).some((n) => n < 0) ? null : next;
  };

  const none = Object.keys(state.dwellings).length === 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the beat moves the stores on
  const { view, dwellings, estate, receivedAt } = useMemo(() => {
    const now = game();
    const hall = state.levels["town-hall"] ?? 0;
    const perDay = all.find((b) => b.id === "town-hall")?.levels[hall - 1]?.income.gold ?? 0;
    const cap = [2000, 4000, 8000, 14_000][state.levels.storage ?? 0] ?? 2000;
    const stored = Math.min(cap, ((now - state.taken) / day) * perDay);
    const market = state.levels.market ?? 0;
    const castle: CastleBuildingsView = {
      now: new Date(now).toISOString(),
      levels: state.levels,
      buildings: buildingStatuses(
        rulesJson.nations[nation],
        all,
        state.levels,
        state.queue,
        rulesJson.construction,
      ).map((b) => ({
        ...b,
        next: b.next && { ...b.next, minutes: Math.min(longest, Math.max(15, b.next.minutes)) },
      })),
      income: {
        stored: { gold: stored },
        ready: { gold: Math.floor(stored) },
        perDay: { gold: perDay },
        caps: { gold: cap },
        fullAt: stored >= cap ? null : new Date(state.taken + (cap / perDay) * day).toISOString(),
      },
      recruits: [],
      market: { rate: [0, 0.5, 0.65, 0.8][market] ?? 0, values: rulesJson.market.values },
      siege: { debuffUntil: null, shieldUntil: null },
    };
    const owner = { nation, cards: mine.map((d) => d.id), army: {} };
    const houses = new Map(Object.entries(state.dwellings));
    return {
      view: castle,
      dwellings: housesView({ dwellings: mine }, owner, houses, {}, now),
      estate: estateView({ dwellings: mine, troops: from.troops }, owner, houses, hall, estateRules),
      receivedAt: Date.now(),
    };
  }, [state, nation, mine, from, game, beat]);

  const build = (id: string) => {
    const b = view.buildings.find((x) => x.id === id);
    if (!b?.next || b.problem) return;
    const { next } = b;
    const balances = pay(state.balances, next.cost, -1);
    if (!balances) {
      setMessage("Не вистачає ресурсів.");
      return;
    }
    const now = game();
    const work = { building: id, level: next.level, startedAt: now, finishesAt: now + next.minutes * 60_000 };
    setState((s) => ({ ...s, balances, queue: [...s.queue, work] }));
  };
  const cancel = (id: string) => setState((s) => ({ ...s, queue: s.queue.filter((q) => q.building !== id) }));
  const raise = (id: string) => {
    const d = mine.find((x) => x.id === id);
    if (!d) return;
    const now = game();
    const old = state.dwellings[id];
    const balances = pay(state.balances, dwellingCost(d, old?.level ?? 0, none) ?? {}, -1);
    if (!balances) {
      setMessage("Не вистачає ресурсів.");
      return;
    }
    const next = { ...(old ? raiseDwelling(d, old, now) : newDwelling(d, now)), archivedAt: null };
    setState((s) => ({ ...s, balances, dwellings: { ...s.dwellings, [id]: next } }));
  };
  const take = (id: string) => {
    const [d, old] = [mine.find((x) => x.id === id), state.dwellings[id]];
    if (!d || !old) return;
    const { state: next, taken } = takeFromDwelling(d, old, game());
    const n = Object.values(taken).reduce((sum, x) => sum + x, 0);
    setMessage(`До казарми пішли: ${n}`);
    setState((s) => ({ ...s, dwellings: { ...s.dwellings, [id]: { ...next, archivedAt: null } } }));
  };
  const place = (id: string, stands: boolean, instead?: string) => {
    const now = game();
    setState((s) => {
      const moved = { ...s.dwellings };
      for (const [house, there] of [...(instead ? [[instead, false] as const] : []), [id, stands] as const]) {
        const h = moved[house];
        if (!h || (h.archivedAt === null) === there) continue;
        moved[house] =
          h.archivedAt === null
            ? { ...h, archivedAt: now }
            : { ...wakeDwelling(h, h.archivedAt, now), archivedAt: null };
      }
      return { ...s, dwellings: moved };
    });
  };

  return (
    <>
      {top?.(state.balances)}
      <CastleTown
        name={`sample.${nation}.${start}`}
        nation={nation}
        view={view}
        receivedAt={receivedAt}
        dwellings={dwellings}
        estate={estate}
        from={from}
        known={known}
        balances={state.balances}
        message={message}
        decor={decor}
        invitation={inviteTo("lab", window.location)}
        title={title}
        onName={setTitle}
        words={["Парк Шевченка", "Краєзнавчий музей Рівненської області", "Лебединка", "Пам'ятник букві Ї", "Театр"]}
        onPut={(thing, place) =>
          setDecor((d) => ({ ...d, places: arrange(d.places, decorRules.places, thing, place) }))
        }
        every={500}
        speed={speed}
        onBuild={build}
        onCancel={cancel}
        onRepair={() => undefined}
        onRaise={raise}
        onTake={take}
        onPlace={place}
        onRecruit={() => undefined}
        onCollect={() => {
          const gold = view.income.ready.gold ?? 0;
          const taken = game();
          setMessage(`Забрано ${gold} золота`);
          setState((s) => ({ ...s, taken, balances: { ...s.balances, gold: s.balances.gold + gold } }));
        }}
        onTrade={({ give, amount, take: want }) => {
          const got = marketQuote(view.market.values, view.market.rate, give, amount, want);
          const balances = pay(state.balances, { [give]: amount }, -1);
          if (!balances || got < 1) return;
          setMessage("Обміняно.");
          setState((s) => ({ ...s, balances: { ...balances, [want]: balances[want] + got } }));
        }}
      />
    </>
  );
}
