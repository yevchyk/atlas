import type { Balances, CastleBuildingsView, CastleView, HeroView, Rarity, ResourceId } from "@atlas/shared";
import { useEffect, useState } from "react";
import { Icon } from "../battle3d/icons";
import { buildingOf } from "../battle3d/portraits";
import { HouseTile } from "../ui/HouseTile";
import { Price, ResourceIcon } from "../ui/Resource";
import { BuildingSheet, duration, emblems, shareDone } from "./BuildingSheet";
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

/** Ticks every `ms` so countdowns move without asking the server. */
function useNow(ms = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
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
  const [open, setOpen] = useState<string | null>(null);
  const shown = view.buildings.find((b) => b.id === open);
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
        <div className="ui-houses">
          {view.buildings.map((b) => (
            <HouseTile
              key={b.id}
              name={b.name}
              picture={buildingOf(b.id)}
              sign={<Icon name={emblems[b.id] ?? "house"} size={40} />}
              level={b.level}
              most={b.maxLevel}
              bad={b.damaged}
              now={
                b.construction
                  ? `Будується рівень ${b.construction.level}: ${duration(Date.parse(b.construction.finishesAt) - gameNow)}`
                  : b.damaged
                    ? "Пошкоджена"
                    : b.next && b.problem === null
                      ? b.level === 0
                        ? "Можна збудувати"
                        : "Можна покращити"
                      : null
              }
              part={b.construction ? shareDone(b.construction, gameNow) : null}
              onOpen={() => setOpen(b.id)}
            />
          ))}
        </div>
        {shown && (
          <BuildingSheet
            building={shown}
            now={gameNow}
            nameOf={nameOf}
            busy={props.busy}
            onBuild={props.onBuild}
            onCancel={props.onCancel}
            onRepair={props.onRepair}
            onClose={() => setOpen(null)}
          />
        )}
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
          <p className="fb-hint">
            Героїв немає. Призначити героєм найняту картку можна у <a href="#/battles/army">«Війську»</a>.
          </p>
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
