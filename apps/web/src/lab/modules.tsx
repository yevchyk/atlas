import type { ReactNode } from "react";
import { BattleModule } from "./BattleModule";
import { BattleScreenModule } from "./BattleScreenModule";
import { CardBuilderModule } from "./CardBuilderModule";
import { CardsModule } from "./CardsModule";
import { CastleModule } from "./CastleModule";
import { CastleScreenModule } from "./CastleScreenModule";
import { CellsModule } from "./CellsModule";
import { ContentModule } from "./ContentModule";
import { CreateCardModule } from "./CreateCardModule";
import { FeedbackModule } from "./FeedbackModule";
import { ForbiddenModule } from "./ForbiddenModule";
import { GalleryModule } from "./GalleryModule";
import { GeolocationModule } from "./GeolocationModule";
import { LairsModule } from "./LairsModule";
import { LocationModule } from "./LocationModule";
import { MapModule } from "./MapModule";
import { ModerationModule } from "./ModerationModule";
import { MovementModule } from "./MovementModule";
import { NearbyModule } from "./NearbyModule";
import { OutpostModule } from "./OutpostModule";
import { RngModule } from "./RngModule";
import { SeasonModule } from "./SeasonModule";
import { ServerBattleModule } from "./ServerBattleModule";
import { TerrainModule } from "./TerrainModule";
import { TradeModule } from "./TradeModule";
import { WalletModule } from "./WalletModule";
import { WorldObjectsModule } from "./WorldObjectsModule";

/**
 * Every game system registers a sandbox here so it can be tried on its own,
 * without playing the game from the start. Add your module when you build one.
 */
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
    id: "castle-screen",
    name: "Екран замку",
    description: "Екран замку гравця на фікстурі: скарбниця, будівлі з таймером, найм, ринок, герої.",
    status: "ready",
    render: () => <CastleScreenModule />,
  },
  {
    id: "feedback",
    name: "Відгуки",
    description: "Форма «Повідомити про проблему» без сервера: що гравець бачить і що піде на сервер.",
    status: "ready",
    render: () => <FeedbackModule />,
  },
  {
    id: "card-builder",
    name: "Конструктор картки",
    description: "Чернетка картки гравця з живим бюджетом очок і правилами з content/ugc/rules.json, без сервера.",
    status: "ready",
    render: () => <CardBuilderModule />,
  },
  {
    id: "create-card",
    name: "Створити картку",
    description: "Екран «Мої картки» на фіктивному сервері: нова картка, арт, умови, подання, відхилена картка.",
    status: "ready",
    render: () => <CreateCardModule />,
  },
  {
    id: "moderation",
    name: "Модерація",
    description:
      "Екран модератора на фіктивній черзі: картка за карткою, позначки фільтра, правки, причина відмови, відгуки.",
    status: "ready",
    render: () => <ModerationModule />,
  },
  {
    id: "gallery",
    name: "Картки гравців",
    description: "Галерея схвалених карток гравців з автором і кнопкою «Поскаржитись», на фікстурі.",
    status: "ready",
    render: () => <GalleryModule />,
  },
  {
    id: "season",
    name: "Конкурс карток",
    description: "Сезонне голосування за картки гравців на фікстурі: голоси, ліміт, підсумки з місцями.",
    status: "ready",
    render: () => <SeasonModule />,
  },
];
