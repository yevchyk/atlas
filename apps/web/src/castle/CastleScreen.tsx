import {
  type BuildingStatus,
  type CastleBuildingsView,
  type CastleView,
  type HeroView,
  marketQuote,
  type ResourceId,
  type WalletChanges,
} from "@atlas/shared";
import { useEffect, useState } from "react";
import { resources } from "../economy/wallet";

const resourceName = (id: string) => resources.find((r) => r.id === id)?.name ?? id;

export const amountsText = (amounts: WalletChanges, empty = "нічого") =>
  Object.entries(amounts)
    .filter(([, amount]) => amount)
    .map(([id, amount]) => `${resourceName(id)} ${Math.floor(amount ?? 0)}`)
    .join(", ") || empty;

const rarityNames: Record<string, string> = {
  common: "звичайна",
  rare: "рідкісна",
  epic: "епічна",
  legendary: "легендарна",
};

const problemText: Record<NonNullable<BuildingStatus["problem"]>, string> = {
  unknown_building: "недоступна",
  max_level: "найвищий рівень",
  requirements: "потрібні інші будівлі",
  busy: "будівельники зайняті",
  already_building: "будується",
};

const effectText: Record<string, (value: number) => string> = {
  "battle-attack": (v) => `атака загону +${Math.round(v * 100)}%`,
  "battle-defense": (v) => `захист загону +${Math.round(v * 100)}%`,
  "build-cost": (v) => `будівлі −${Math.round(v * 100)}% ціни`,
  "build-time": (v) => `будівництво −${Math.round(v * 100)}% часу`,
  "view-points": (v) => `+${v} точок поруч`,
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

export interface CastleScreenProps {
  castle: CastleView;
  factionName: string;
  view: CastleBuildingsView;
  /** Client time (Date.now()) when `view` came from the server: game time runs on from `view.now`. */
  receivedAt: number;
  heroes: HeroView[];
  creatureName: (id: string) => string;
  busy?: boolean;
  message?: string | null;
  onBuild: (building: string) => void;
  onCancel: (building: string) => void;
  onRepair: (building: string) => void;
  onRecruit: (creature: string) => void;
  onCollect: () => void;
  onTrade: (trade: { give: ResourceId; amount: number; take: ResourceId }) => void;
  /** 1 on its own page; 2 inside another page (the Lab) that has its own title. */
  headingLevel?: 1 | 2;
}

/** The castle: income, buildings with timers, recruiting, market and heroes. Pure view; actions go up. */
export function CastleScreen(props: CastleScreenProps) {
  const { castle, view, heroes } = props;
  const Title = props.headingLevel === 2 ? "h2" : "h1";
  const clock = useNow();
  const gameNow = Date.parse(view.now) + (clock - props.receivedAt);
  const [trade, setTrade] = useState<{ give: ResourceId; amount: number; take: ResourceId }>({
    give: "wood",
    amount: 10,
    take: "gold",
  });
  const gold = view.income.ready.gold ?? 0;
  const goldCap = view.income.caps.gold ?? 0;
  const goldStored = view.income.stored.gold ?? 0;

  return (
    <div className="castle">
      <header className="castle-header">
        <div>
          <Title>Замок</Title>
          <p className="muted">
            {props.factionName} · на карті {castle.lat.toFixed(4)}, {castle.lng.toFixed(4)} · перенести можна після{" "}
            {new Date(castle.relocateAfter).toLocaleDateString("uk-UA")}
          </p>
        </div>
      </header>

      {props.message && (
        <p className="notice" role="status">
          {props.message}
        </p>
      )}
      {view.siege.debuffUntil && (
        <p className="notice notice-blocking" role="status">
          Замок нещодавно взяли в облогу: до {new Date(view.siege.debuffUntil).toLocaleString("uk-UA")} дохід і приріст
          найму слабші.
        </p>
      )}
      {view.siege.shieldUntil && (
        <p className="notice" role="status">
          Захисний щит: до {new Date(view.siege.shieldUntil).toLocaleString("uk-UA")} замок не можна взяти в облогу.
        </p>
      )}

      <section className="castle-panel castle-income">
        <div>
          <h2>Скарбниця</h2>
          <p className="castle-big">{gold} золота</p>
          <div className="meter" title={`${Math.floor(goldStored)} з ${goldCap}`}>
            <div style={{ width: `${goldCap ? Math.min(100, (goldStored / goldCap) * 100) : 0}%` }} />
          </div>
          <p className="muted">
            За добу: {amountsText(view.income.perDay)}. Вміщає: {amountsText(view.income.caps)}.{" "}
            {view.income.fullAt
              ? `Заповниться за ${duration(Date.parse(view.income.fullAt) - gameNow)}.`
              : "Ратуша ще нічого не дає."}
          </p>
        </div>
        <button type="button" className="primary" disabled={props.busy || gold < 1} onClick={props.onCollect}>
          Забрати
        </button>
      </section>

      <section>
        <h2>Будівлі</h2>
        <div className="castle-grid">
          {view.buildings.map((building) => {
            const left = building.construction ? Date.parse(building.construction.finishesAt) - gameNow : 0;
            const total = building.construction
              ? Date.parse(building.construction.finishesAt) - Date.parse(building.construction.startedAt)
              : 1;
            return (
              <article key={building.id} className={building.damaged ? "castle-card damaged" : "castle-card"}>
                <h3>
                  {building.name}
                  {building.damaged && <span className="badge">пошкоджена</span>}
                </h3>
                <p className="pips" title={`рівень ${building.level} з ${building.maxLevel}`}>
                  {Array.from({ length: building.maxLevel }, (_, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: pips are positional
                    <span key={i} className={i < building.level ? "pip on" : "pip"} />
                  ))}
                </p>
                <p className="muted small">{building.description}</p>
                {building.damaged && (
                  <>
                    <p className="small">
                      Не працює до ремонту. Ремонт: {amountsText(building.repairCost ?? {}, "безкоштовно")}.
                    </p>
                    <button
                      type="button"
                      className="primary"
                      disabled={props.busy}
                      onClick={() => props.onRepair(building.id)}
                    >
                      Відремонтувати
                    </button>
                  </>
                )}
                {building.construction ? (
                  <>
                    <p>
                      Будується рівень {building.construction.level}: {duration(left)}
                    </p>
                    <div className="meter">
                      <div style={{ width: `${Math.min(100, Math.max(0, (1 - left / total) * 100))}%` }} />
                    </div>
                    <button type="button" disabled={props.busy} onClick={() => props.onCancel(building.id)}>
                      Скасувати
                    </button>
                  </>
                ) : building.next ? (
                  <>
                    <p className="small">
                      Рівень {building.next.level}: {amountsText(building.next.cost, "безкоштовно")} ·{" "}
                      {duration(building.next.minutes * 60_000)}
                    </p>
                    {Object.keys(building.missing).length > 0 && (
                      <p className="muted small">
                        Потрібно:{" "}
                        {Object.entries(building.missing)
                          .map(([id, level]) => `${view.buildings.find((b) => b.id === id)?.name ?? id} ${level}`)
                          .join(", ")}
                      </p>
                    )}
                    <button
                      type="button"
                      className={building.problem ? undefined : "primary"}
                      disabled={props.busy || building.problem !== null}
                      onClick={() => props.onBuild(building.id)}
                    >
                      {building.problem
                        ? problemText[building.problem]
                        : building.level === 0
                          ? "Збудувати"
                          : "Покращити"}
                    </button>
                  </>
                ) : (
                  <p className="muted small">Найвищий рівень.</p>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section>
        <h2>Найм</h2>
        {view.recruits.length === 0 ? (
          <p className="muted">Найм відкривають житла: збудуй житло своєї фракції.</p>
        ) : (
          <div className="castle-grid">
            {view.recruits.map((offer) => (
              <article key={offer.creature} className="castle-card">
                <h3>{offer.name}</h3>
                <p className="muted small">
                  {rarityNames[offer.rarity] ?? offer.rarity} · {offer.perWeek} на тиждень · до {offer.cap}
                </p>
                <p className="castle-big">{offer.available} готово</p>
                <p className="small">Ціна: {amountsText(offer.cost)}</p>
                <button
                  type="button"
                  className="primary"
                  disabled={props.busy || offer.available < 1}
                  onClick={() => props.onRecruit(offer.creature)}
                >
                  Найняти
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="castle-panel">
        <div>
          <h2>Ринок</h2>
          {view.market.rate <= 0 ? (
            <p className="muted">Обмін відкриває ринок.</p>
          ) : (
            <div className="row">
              <span>Курс {Math.round(view.market.rate * 100)}%. Віддати</span>
              <input
                type="number"
                min={1}
                aria-label="Скільки віддати"
                value={trade.amount}
                onChange={(event) => setTrade({ ...trade, amount: Math.max(1, Number(event.target.value) || 1) })}
                style={{ width: 90 }}
              />
              <select
                aria-label="Що віддати"
                value={trade.give}
                onChange={(event) => setTrade({ ...trade, give: event.target.value as ResourceId })}
              >
                {resources.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <span>за</span>
              <select
                aria-label="Що взяти"
                value={trade.take}
                onChange={(event) => setTrade({ ...trade, take: event.target.value as ResourceId })}
              >
                {resources.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <span>
                →{" "}
                <strong>
                  {marketQuote(view.market.values, view.market.rate, trade.give, trade.amount, trade.take)}
                </strong>
              </span>
              <button type="button" disabled={props.busy} onClick={() => props.onTrade(trade)}>
                Обміняти
              </button>
            </div>
          )}
        </div>
      </section>

      <section>
        <h2>Герої</h2>
        {heroes.length === 0 ? (
          <p className="muted">Героїв немає. Будь-яка постійна картка може стати героєм.</p>
        ) : (
          <ul className="castle-heroes">
            {heroes.map((hero) => (
              <li key={hero.cardId}>
                <strong>{props.creatureName(hero.creatureId)}</strong> · рівень {hero.level}
                {hero.battleId ? " · веде бій" : ""}
                {hero.outUntil ? " · оговтується" : ""}
                {Object.keys(hero.effects).length > 0 && (
                  <span className="muted">
                    {" "}
                    ·{" "}
                    {Object.entries(hero.effects)
                      .map(([kind, value]) => effectText[kind]?.(value ?? 0) ?? kind)
                      .join(", ")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
