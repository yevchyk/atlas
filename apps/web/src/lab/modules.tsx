import { lazy, type ReactNode, Suspense } from "react";
import { BattleModule } from "./BattleModule";
import { BattleScreenModule } from "./BattleScreenModule";
import { BetaModule } from "./BetaModule";
import { CardsModule } from "./CardsModule";
import { CastleModule } from "./CastleModule";
import { CastleScreenModule } from "./CastleScreenModule";
import { CellsModule } from "./CellsModule";
import { ContentModule } from "./ContentModule";
import { ForbiddenModule } from "./ForbiddenModule";
import { GeolocationModule } from "./GeolocationModule";
import { GuardModule } from "./GuardModule";
import { LairsModule } from "./LairsModule";
import { LocationModule } from "./LocationModule";
import { MapModule } from "./MapModule";
import { MovementModule } from "./MovementModule";
import { NearbyModule } from "./NearbyModule";
import { NightModule } from "./NightModule";
import { OutpostModule } from "./OutpostModule";
import { RngModule } from "./RngModule";
import { ServerBattleModule } from "./ServerBattleModule";
import { TerrainModule } from "./TerrainModule";
import { TradeModule } from "./TradeModule";
import { WalletModule } from "./WalletModule";
import { WorldObjectsModule } from "./WorldObjectsModule";

/**
 * Every game system registers a sandbox here so it can be tried on its own,
 * without playing the game from the start. Add your module when you build one.
 */
/** Brings its own 3D library, so it loads only when opened. */
const FieldBattleModule = lazy(() => import("./FieldBattleModule").then((m) => ({ default: m.FieldBattleModule })));
const TownModule = lazy(() => import("./TownModule").then((m) => ({ default: m.TownModule })));
const YardModule = lazy(() => import("./YardModule").then((m) => ({ default: m.YardModule })));
const SlotsModule = lazy(() => import("./SlotsModule").then((m) => ({ default: m.SlotsModule })));
const EstateModule = lazy(() => import("./EstateModule").then((m) => ({ default: m.EstateModule })));
const VisitModule = lazy(() => import("./VisitModule").then((m) => ({ default: m.VisitModule })));
const PointsModule = lazy(() => import("./PointsModule").then((m) => ({ default: m.PointsModule })));
const LivingCardsModule = lazy(() => import("./LivingCardsModule").then((m) => ({ default: m.LivingCardsModule })));

export interface LabModule {
  id: string;
  name: string;
  description: string;
  status: "ready" | "planned";
  render?: () => ReactNode;
}

export const labModules: LabModule[] = [
  {
    id: "content",
    name: "Контент",
    description: "Істоти з /content, їхні характеристики й вартість в очках бюджету.",
    status: "ready",
    render: () => <ContentModule />,
  },
  {
    id: "rng",
    name: "Детермінована випадковість",
    description: "Той самий seed дає ту саму послідовність. На цьому стоїть повтор боїв.",
    status: "ready",
    render: () => <RngModule />,
  },
  {
    id: "location",
    name: "Симулятор локації",
    description:
      "Поставити гравця в точку або пройти маршрут із прискоренням часу. Позиція йде на сервер як simulator.",
    status: "ready",
    render: () => <LocationModule />,
  },
  {
    id: "cells",
    name: "Комірки H3",
    description: "Як карта ділиться на комірки навколо гравця: власна комірка, комірки в радіусі.",
    status: "ready",
    render: () => <CellsModule />,
  },
  {
    id: "geolocation",
    name: "Геолокація",
    description: "Справжній GPS браузера і екрани, які бачить гравець без доступу до місцезнаходження.",
    status: "ready",
    render: () => <GeolocationModule />,
  },
  {
    id: "terrain",
    name: "Місцевість",
    description: "Тип місцевості комірок з OpenStreetMap: ліс, вода, луки, гори, житлове, промзона, центр.",
    status: "ready",
    render: () => <TerrainModule />,
  },
  {
    id: "forbidden",
    name: "Заборонені зони",
    description: "Де гра ніколи не ставить об'єктів: залізниці, траси, вода, військові й приватні території, цвинтарі.",
    status: "ready",
    render: () => <ForbiddenModule />,
  },
  {
    id: "world-objects",
    name: "Об'єкти світу",
    description: "Автогенерація млинів, шахт, скринь у комірках: за місцевістю, детерміновано за періодом.",
    status: "ready",
    render: () => <WorldObjectsModule />,
  },
  {
    id: "nearby",
    name: "Що поруч",
    description: "Набір із N найближчих об'єктів, який бачить гравець, і як він оновлюється.",
    status: "ready",
    render: () => <NearbyModule />,
  },
  {
    id: "wallet",
    name: "Гаманець",
    description: "Ресурси гравця і журнал кожної зміни; спроба піти в мінус.",
    status: "ready",
    render: () => <WalletModule />,
  },
  {
    id: "movement",
    name: "Античит переміщень",
    description: "Сервер відкидає неможливі стрибки GPS між двома точками.",
    status: "ready",
    render: () => <MovementModule />,
  },
  {
    id: "trade",
    name: "Обмін",
    description: "Пряма угода між двома гравцями: атомарно, ресурси не губляться й не з'являються.",
    status: "ready",
    render: () => <TradeModule />,
  },
  {
    id: "map",
    name: "Карта",
    description: "Карта MapLibre + OpenFreeMap зі стилем із репозиторію.",
    status: "ready",
    render: () => <MapModule />,
  },
  {
    id: "outposts",
    name: "Аванпост",
    description: "Поставити аванпост, ліниве накопичення зі стелею, збір у гаманець, перемотка часу.",
    status: "ready",
    render: () => <OutpostModule />,
  },
  {
    id: "first-steps",
    name: "Перші кроки, місця й герої",
    description:
      "Що робити далі, знахідки у скринях, щоденник мандрівника, панелі місць на мапі, хто веде битви. На вигаданих даних.",
    status: "ready",
    render: () => <BetaModule />,
  },
  {
    id: "cards",
    name: "Картки й загін",
    description: "Картки гравця (постійні й тимчасові), стартовий набір і загін для бою.",
    status: "ready",
    render: () => <CardsModule />,
  },
  {
    id: "lairs",
    name: "Лігва",
    description: "Точки з істотами: склад за місцевістю, ріст загону з часом, зачистка.",
    status: "ready",
    render: () => <LairsModule />,
  },
  {
    id: "battle",
    name: "Бій",
    description: "Етап 2: бій між двома загонами — черга ходів, ряди, журнал.",
    status: "ready",
    render: () => <BattleModule />,
  },
  {
    id: "server-battle",
    name: "Бій із лігвом (сервер)",
    description: "Справжній бій на сервері: старт біля лігва, ходи, ліміт часу, швидкий бій.",
    status: "ready",
    render: () => <ServerBattleModule />,
  },
  {
    id: "battle-screen",
    name: "Екран бою (Phaser)",
    description:
      "Бій на екрані: два ряди з кожного боку, анімації атак, шкоди, станів і смерті з журналу бою. Повтор тестового бою або гра з кнопками ходу й автобоєм.",
    status: "ready",
    render: () => <BattleScreenModule />,
  },

  {
    id: "castle",
    name: "Замок",
    description:
      "Замок із сервера: закласти, будівлі, дохід, найм, ринок, гарнізон; замки поруч у публічних точках і облога (з 1 км).",
    status: "ready",
    render: () => <CastleModule />,
  },
  {
    id: "town",
    name: "Місто в 3D",
    description: "Замок гравця як місто: будівлі ростуть на очах, камера літає, дотик відкриває будівлю.",
    status: "ready",
    render: () => (
      <Suspense>
        <TownModule />
      </Suspense>
    ),
  },
  {
    id: "slots",
    name: "Комірки загонів",
    description: "Місця для загонів у героїв і в замку: переставити, з'єднати, поділити, відпустити; хто за брамою.",
    status: "ready",
    render: () => (
      <Suspense fallback={<p>Завантажуємо…</p>}>
        <SlotsModule />
      </Suspense>
    ),
  },
  {
    id: "estate",
    name: "Будівлі бійців",
    description:
      "Місця за рівнем ратуші, креслення з повного загону, архів і обмін місцями, господарі будівель, місця сили України.",
    status: "ready",
    render: () => (
      <Suspense fallback={<p>Завантажуємо…</p>}>
        <EstateModule />
      </Suspense>
    ),
  },
  {
    id: "yard",
    name: "Двір і річка",
    description:
      "Звідки можна почати облогу: що закриває вода, що дає рівень Мулярні й що бачить нападник на кожному боці.",
    status: "ready",
    render: () => (
      <Suspense fallback={<p>Міряємо двір…</p>}>
        <YardModule />
      </Suspense>
    ),
  },
  {
    id: "visit",
    name: "У гості",
    description: "Чужий двір очима гостя: доми, речі на майдані, стіл із гостинцями.",
    status: "ready",
    render: () => (
      <Suspense fallback={<p>Стукаємо у браму…</p>}>
        <VisitModule />
      </Suspense>
    ),
  },
  {
    id: "castle-screen",
    name: "Екран замку",
    description: "Екран замку гравця на фікстурі: скарбниця, будівлі з таймером, найм, ринок, герої.",
    status: "ready",
    render: () => <CastleScreenModule />,
  },
  {
    id: "guards",
    name: "Варта",
    description: "Хто стоїть біля пам'яток міста: вимпели, картка місця, де варта буває і як місто ділиться саме.",
    status: "ready",
    render: () => <GuardModule />,
  },
  {
    id: "night",
    name: "Нічна орда",
    description: "Ранок після ночі й вечір перед нею на вигаданих даних: вистояв, прорвались, хто прийде сьогодні.",
    status: "ready",
    render: () => <NightModule />,
  },
  {
    id: "field-battle",
    name: "Великі битви",
    description: "Загони у 3D на полі зі справжнього міста: накази за очки, стрій, дух, облога замку.",
    status: "ready",
    render: () => (
      <Suspense fallback={<p>Завантаження…</p>}>
        <FieldBattleModule />
      </Suspense>
    ),
  },
  {
    id: "first-battle",
    name: "Перший бій",
    description: "Три хвилини навчання: Ярема говорить, потрібне світиться, час чекає на гравця.",
    status: "ready",
    render: () => (
      <Suspense fallback={<p>Завантаження…</p>}>
        <FieldBattleModule first />
      </Suspense>
    ),
  },
  {
    id: "living-cards",
    name: "Живі картки",
    description: "Мальовані картки великих битв: дихання, вітер, сніг і вогонь поверх нерухомої картини.",
    status: "ready",
    render: () => (
      <Suspense fallback={<p>Завантаження…</p>}>
        <LivingCardsModule />
      </Suspense>
    ),
  },
  {
    id: "points",
    name: "Бали істот",
    description: "Скільки коштують стати, риси й уміння та скільки таких бійців буде в повному загоні.",
    status: "ready",
    render: () => (
      <Suspense fallback={<p>Завантаження…</p>}>
        <PointsModule />
      </Suspense>
    ),
  },
];
