import type {
  Balances,
  BuildingStatus,
  CastleBuildingsView,
  CastleView,
  HeroView,
  Rarity,
  ResourceId,
} from "@atlas/shared";
import { useEffect, useState } from "react";
import { Icon } from "../battle3d/icons";
import { buildingOf } from "../battle3d/portraits";
import { Price, ResourceIcon } from "../ui/Resource";
import { Market, type Trade } from "./Market";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./household.css";

const rarityNames: Record<Rarity, string> = {
  common: "звичайна",
  rare: "рідкісна",
  epic: "епічна",
  legendary: "легендарна",
};

const problemText: Record<NonNullable<BuildingStatus["problem"]>, string> = {
  unknown_building: "Недоступна",
  max_level: "Найвищий рівень",
  requirements: "Потрібні інші будівлі",
  busy: "Будівельники зайняті",
  already_building: "Будується",
};

const emblems: Record<string, string> = {
  "town-hall": "castle",
  storage: "chest",
  market: "scales",
  infirmary: "regrowth",
};

/** Ticks every `ms` so countdowns move without asking the server. */
function useNow(ms = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

function duration(ms: number): string {
  if (ms <= 0) return "готово";
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `${minutes} хв`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return minutes % 60 === 0 ? `${hours} год` : `${hours} год ${minutes % 60} хв`;
  return `${Math.round(hours / 24)} дн`;
}

const day = (iso: string) =>
  new Date(iso).toLocaleString("uk-UA", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

export interface CastleScreenProps {
  castle: CastleView;
  factionName: string;
  view: CastleBuildingsView;
  /** Client time (Date.now()) when `view` came from the server: game time runs on from `view.now`. */
  receivedAt: number;
  heroes: HeroView[];
  creatureName: (id: string) => string;
  /** What the player has; null while unknown. */
  balances: Balances | null;
  busy?: boolean;
  message?: string | null;
  onBuild: (building: string) => void;
  onCancel: (building: string) => void;
  onRepair: (building: string) => void;
  onRecruit: (creature: string) => void;
  onCollect: () => void;
  onTrade: (trade: { give: ResourceId; amount: number; take: ResourceId }) => void;
}

/** The household of a castle: income, buildings with timers, recruiting, market and heroes. Pure view; actions go up. */
export function CastleScreen(props: CastleScreenProps) {
  const { castle, view, heroes } = props;
  const clock = useNow();
  const gameNow = Date.parse(view.now) + (clock - props.receivedAt);
  const gold = view.income.ready.gold ?? 0;
  const goldCap = view.income.caps.gold ?? 0;
  const goldStored = view.income.stored.gold ?? 0;
  const nameOf = (id: string) => view.buildings.find((b) => b.id === id)?.name ?? id;

  return (
    <div className="hs">
      {props.message && (
        <p className="hs-said" role="status">
          {props.message}
        </p>
      )}

      <section className="hs-gold" aria-label="Скарбниця">
        <ResourceIcon id="gold" />
        <div>
          <b>{gold} золота</b>
          <span className="fb-bar">
            <i style={{ width: `${goldCap ? Math.min(100, (goldStored / goldCap) * 100) : 0}%` }} />
          </span>
          <small>
            {view.income.fullAt && Date.parse(view.income.fullAt) > gameNow
              ? `${(view.income.perDay.gold ?? 0).toLocaleString("uk-UA")} на добу, повна за ${duration(Date.parse(view.income.fullAt) - gameNow)}`
              : goldCap > 0 && (view.income.fullAt || goldStored >= goldCap)
                ? "Скарбниця повна"
                : "Ратуша ще нічого не дає"}
          </small>
        </div>
        <button type="button" className="fb-main" disabled={props.busy || gold < 1} onClick={props.onCollect}>
          Забрати
        </button>
      </section>
      {view.siege.debuffUntil && (
        <p className="hs-siege bad">
          <Icon name="condition" size={18} />
          Після облоги дохід і найм слабші до {day(view.siege.debuffUntil)}.
        </p>
      )}
      {view.siege.shieldUntil && (
        <p className="hs-siege">
          <Icon name="hold" size={18} />
          Щит: до {day(view.siege.shieldUntil)} на замок не нападуть.
        </p>
      )}

      <section>
        <h2>Будівлі</h2>
        <div className="fb-dwellings">
          {view.buildings.map((building) => (
            <Building
              key={building.id}
              building={building}
              now={gameNow}
              nameOf={nameOf}
              busy={props.busy}
              onBuild={props.onBuild}
              onCancel={props.onCancel}
              onRepair={props.onRepair}
            />
          ))}
        </div>
      </section>

      <section>
        <h2>Найм</h2>
        {view.recruits.length === 0 ? (
          <p className="fb-hint">Збудуй житло своєї фракції, і до замку прийдуть ті, кого можна найняти.</p>
        ) : (
          <ul className="hs-rows">
            {view.recruits.map((offer) => (
              <li key={offer.creature}>
                <span className="hs-emblem">
                  <Icon name="monster" size={22} />
                </span>
                <div>
                  <b>{offer.name}</b>
                  <small>
                    {rarityNames[offer.rarity as Rarity] ?? offer.rarity}, {offer.perWeek} на тиждень
                  </small>
                  <Price of={offer.cost} />
                </div>
                <button
                  type="button"
                  className="fb-main"
                  disabled={props.busy || offer.available < 1}
                  onClick={() => props.onRecruit(offer.creature)}
                  aria-label="Найняти"
                >
                  {offer.available < 1 ? "Ще немає" : `Найняти · ${offer.available}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>Ринок</h2>
        {view.market.rate <= 0 ? (
          <p className="fb-hint">Збудуй ринок, щоб міняти одні ресурси на інші.</p>
        ) : (
          <Market
            market={view.market}
            balances={props.balances}
            busy={props.busy}
            onTrade={(trade: Trade) => props.onTrade(trade)}
          />
        )}
      </section>

      <section>
        <h2>Герої</h2>
        {heroes.length === 0 ? (
          <p className="fb-hint">Героїв немає. Будь-яка постійна картка може стати героєм.</p>
        ) : (
          <ul className="hs-rows">
            {heroes.map((hero) => (
              <li key={hero.cardId}>
                <span className="hs-emblem">
                  <Icon name="star" size={22} />
                </span>
                <div>
                  <b>{props.creatureName(hero.creatureId)}</b>
                  <small>
                    {hero.level} рівень{hero.battleId ? ", у бою" : hero.outUntil ? ", відпочиває" : ", вдома"}
                  </small>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="fb-hint">
        {props.factionName}. Перенести замок можна після{" "}
        {new Date(castle.relocateAfter).toLocaleDateString("uk-UA", { day: "numeric", month: "long" })}.
      </p>
    </div>
  );
}

function Building(p: {
  building: BuildingStatus;
  now: number;
  nameOf: (id: string) => string;
  busy?: boolean;
  onBuild: (building: string) => void;
  onCancel: (building: string) => void;
  onRepair: (building: string) => void;
}) {
  const { building, now, busy } = p;
  const { construction, next, damaged } = building;
  const picture = buildingOf(building.id);
  const left = construction ? Date.parse(construction.finishesAt) - now : 0;
  const total = construction ? Date.parse(construction.finishesAt) - Date.parse(construction.startedAt) : 1;
  const missing = Object.entries(building.missing);
  return (
    <article className={`${building.level > 0 ? "built" : ""} ${damaged ? "hs-damaged" : ""}`}>
      {picture && <img className="fb-building" src={picture} alt="" loading="lazy" />}
      <header>
        <h3>
          {!picture && <Icon name={emblems[building.id] ?? "house"} size={22} />}
          {building.name}
        </h3>
        <span className="fb-levels" role="img" aria-label={`Рівень ${building.level} з ${building.maxLevel}`}>
          {Array.from({ length: building.maxLevel }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: dots of a level never change places
            <i key={i} className={i < building.level ? "full" : ""} />
          ))}
        </span>
      </header>
      <p>{building.description}</p>
      {damaged && <p className="hs-bad">Пошкоджена, не працює до ремонту.</p>}
      {missing.length > 0 && (
        <p className="hs-needs">Потрібно: {missing.map(([id, level]) => `${p.nameOf(id)} ${level}`).join(", ")}</p>
      )}
      {construction && (
        <div className="hs-works">
          <b>
            Будується рівень {construction.level}: {duration(left)}
          </b>
          <span className="fb-bar">
            <i style={{ width: `${Math.min(100, Math.max(0, (1 - left / total) * 100))}%` }} />
          </span>
        </div>
      )}
      <footer>
        {damaged && (
          <>
            <button type="button" className="fb-main" disabled={busy} onClick={() => p.onRepair(building.id)}>
              Відремонтувати
            </button>
            <Price of={building.repairCost ?? {}} />
          </>
        )}
        {construction ? (
          <button type="button" className="fb-quiet" disabled={busy} onClick={() => p.onCancel(building.id)}>
            Скасувати
          </button>
        ) : next && !damaged ? (
          <>
            <button
              type="button"
              className="fb-main"
              disabled={busy || building.problem !== null}
              onClick={() => p.onBuild(building.id)}
            >
              {building.problem ? problemText[building.problem] : building.level === 0 ? "Збудувати" : "Покращити"}
            </button>
            <span className="hs-cost">
              <Price of={next.cost} />
              <small>{duration(next.minutes * 60_000)}</small>
            </span>
          </>
        ) : (
          !next && <small className="fb-hint">Найвищий рівень</small>
        )}
      </footer>
    </article>
  );
}
