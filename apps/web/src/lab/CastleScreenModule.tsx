import type { CastleBuildingsView, DwellingView } from "@atlas/shared";
import { useMemo, useState } from "react";
import { creatureName } from "../castle/creatures";
import { Ledger } from "../castle/Ledger";
import type { Hour } from "../town3d/hour";
import { InFrame } from "./InFrame";

const HOUR = 3_600_000;

/** A grove castle in the middle of things: a storage going up, a dwelling with cards to recruit, a market. */
function fixture(now: number): { movesFrom: number; view: CastleBuildingsView } {
  const at = (ms: number) => new Date(now + ms).toISOString();
  return {
    movesFrom: now - HOUR,
    view: {
      now: at(0),
      levels: { "town-hall": 2, market: 1, "grove-dwelling-1": 1 },
      buildings: [
        {
          id: "town-hall",
          name: "Ратуша",
          description: "Серце замку: щоденне золото (500, 1000, 2000 за рівнями) і рівень замку.",
          level: 2,
          maxLevel: 3,
          construction: null,
          next: { level: 3, cost: { gold: 5000, wood: 20, ore: 20, crystal: 5 }, minutes: 480, requires: {} },
          problem: "busy",
          missing: {},
        },
        {
          id: "storage",
          name: "Сховище",
          description: "Скільки доходу замок тримає, поки ти його не забрав.",
          level: 0,
          maxLevel: 3,
          construction: { level: 1, startedAt: at(-12 * 60_000), finishesAt: at(18 * 60_000) },
          next: { level: 1, cost: { gold: 800, wood: 10 }, minutes: 30, requires: {} },
          problem: "already_building",
          missing: {},
        },
        {
          id: "market",
          name: "Ринок",
          description: "Обмін ресурсів із гільдією торговців: 50%, 65%, 80% вартості за рівнями.",
          level: 1,
          maxLevel: 3,
          construction: null,
          next: { level: 2, cost: { gold: 2500, wood: 15, ore: 10 }, minutes: 180, requires: { "town-hall": 2 } },
          problem: "busy",
          missing: {},
        },
        {
          id: "infirmary",
          name: "Лазарет",
          description: "Лікує поранених у постійних картках.",
          level: 1,
          maxLevel: 2,
          construction: null,
          next: { level: 2, cost: { gold: 3000, wood: 20, ore: 15, mercury: 2 }, minutes: 240, requires: {} },
          problem: "busy",
          missing: {},
          damaged: true,
          repairCost: { gold: 360, wood: 3, ore: 2 },
        },
        {
          id: "grove-dwelling-1",
          name: "Заповідний гай",
          description: "Старий ліс за муром. Щотижня звідси приходять ті, кого можна найняти.",
          level: 1,
          maxLevel: 2,
          construction: null,
          next: { level: 2, cost: { gold: 1500, wood: 10, gems: 2 }, minutes: 180, requires: { "town-hall": 2 } },
          problem: "busy",
          missing: {},
        },
      ],
      income: {
        stored: { gold: 642.5 },
        ready: { gold: 642 },
        perDay: { gold: 1000 },
        caps: { gold: 2000 },
        fullAt: at(32.6 * HOUR),
      },
      recruits: [
        {
          creature: "moss-sentinel",
          name: "Моховий вартовий",
          rarity: "common",
          available: 1,
          perWeek: 1,
          cap: 2,
          cost: { gold: 300 },
        },
        {
          creature: "willow-healer",
          name: "Вербова цілителька",
          rarity: "rare",
          available: 0,
          perWeek: 1,
          cap: 2,
          cost: { gold: 900, crystal: 1 },
        },
      ],
      market: { rate: 0.5, values: { gold: 1, wood: 50, ore: 50, mercury: 150, sulfur: 150, crystal: 150, gems: 150 } },
      siege: { debuffUntil: at(20 * HOUR), shieldUntil: at(92 * HOUR) },
    },
  };
}

/** One house with fighters at the door, one that is yet to be built. */
const dwellings: DwellingView[] = [
  {
    id: "kurin",
    level: 1,
    open: true,
    archived: false,
    cost: { gold: 2500, wood: 25 },
    stock: [
      { troop: "kozak", perWeek: 60, ready: 11, most: 24, next: 2 * HOUR },
      { troop: "kharakternyk", perWeek: 0, ready: 0, most: 0, next: null },
    ],
  },
  {
    id: "steppe-stable",
    level: 0,
    open: true,
    archived: false,
    cost: { gold: 1800, wood: 12, ore: 4 },
    stock: [{ troop: "vershnyk", perWeek: 30, ready: 0, most: 9, next: null }],
  },
];

/** The ledger of a castle on fixture data: no server needed; buttons only say what they would do. */
export function CastleScreenModule() {
  const [receivedAt] = useState(() => Date.now());
  const data = useMemo(() => fixture(receivedAt), [receivedAt]);
  const [message, setMessage] = useState<string | null>(null);
  const [hour, setHour] = useState<Hour | null>(null);
  return (
    <div>
      <p className="muted">
        Фікстура без сервера; кнопки лише кажуть, що зробили б. Справжній екран — на <a href="#/castle">#/castle</a>{" "}
        після входу.
      </p>
      <InFrame>
        <div className="fb fb-hall">
          <header>
            <h2 className="fb-hall-title">Замок</h2>
          </header>
          <div className="fb-hall-body">
            <Ledger
              move={{ from: data.movesFrom, go: () => setMessage("(фікстура) Перенести замок") }}
              army={{
                nation: "volnytsia",
                dwellings,
                estate: { places: 8, taken: 1, next: { level: 3, places: 12 }, offers: [] },
              }}
              view={data.view}
              receivedAt={receivedAt}
              balances={{ gold: 6200, wood: 34, ore: 21, mercury: 1, sulfur: 0, crystal: 7, gems: 2 }}
              message={message}
              hour={hour}
              onHour={setHour}
              onFlight={() => setMessage("(фікстура) Обліт міста")}
              onRaise={(id) => setMessage(`(фікстура) Збудувати: ${id}`)}
              onTake={(id) => setMessage(`(фікстура) Забрати бійців: ${id}`)}
              onPlace={(id, stands) => setMessage(`(фікстура) ${stands ? "Поставити" : "В архів"}: ${id}`)}
              onBuild={(id) => setMessage(`(фікстура) Будувати: ${id}`)}
              onCancel={(id) => setMessage(`(фікстура) Скасувати: ${id}`)}
              onRepair={(id) => setMessage(`(фікстура) Відремонтувати: ${id}`)}
              onRecruit={(creature) => setMessage(`(фікстура) Найняти: ${creatureName(creature)}`)}
              onCollect={() => setMessage("(фікстура) Забрати дохід")}
              onTrade={(trade) => setMessage(`(фікстура) Обмін: ${trade.amount} ${trade.give} → ${trade.take}`)}
            />
          </div>
        </div>
      </InFrame>
    </div>
  );
}
