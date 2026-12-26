import type { ClipName } from "@atlas/models";
import type { BeastBuild, BirdBuild, HumanBuild, HumanPlace, ModelRecipe, ModelSlotId } from "@atlas/shared";

/** Everything the forge says about bodies, clothes and colours. */

export const places: Record<HumanPlace, string> = {
  hair: "Волосся",
  beard: "Борода",
  hat: "Голова",
  face: "Обличчя",
  torso: "Одяг",
  legs: "Ноги",
  feet: "Взуття",
  shoulders: "Плечі",
  cloak: "Плащ",
  back: "За спиною",
  tail: "Хвіст",
  main: "Права рука",
  off: "Ліва рука",
};

const partNames: Record<string, string> = {
  none: "нічого",
  bare: "голе",
  oseledets: "оселедець",
  short: "коротке",
  long: "довге",
  braid: "коса",
  bun: "вузол",
  wild: "скуйовджене",
  willow: "верболіз",
  moustache: "вуса",
  "long-moustache": "довгі вуса",
  beard: "борода",
  "long-beard": "довга борода",
  papakha: "папаха",
  "sash-hat": "шапка зі шликом",
  helmet: "шолом",
  "war-helmet": "глухий шолом",
  hood: "каптур",
  wreath: "вінок",
  "fur-hat": "хутряна шапка",
  horns: "роги",
  scarf: "хустка",
  goggles: "окуляри",
  "wide-hat": "крислатий капелюх",
  circlet: "обруч",
  antlers: "оленячі роги",
  "gas-mask": "протигаз",
  bandana: "пов'язка",
  tusks: "ікла",
  zhupan: "жупан",
  shirt: "сорочка",
  mail: "кольчуга",
  lamellar: "пластинчастий обладунок",
  cuirass: "кіраса",
  "field-jacket": "польова куртка",
  dress: "сукня",
  rags: "лахміття",
  robe: "мантія",
  sharovary: "шаровари",
  trousers: "штани",
  greaves: "поножі",
  skirt: "спідниця",
  loincloth: "пов'язка на стегнах",
  boots: "чоботи",
  hooves: "копита",
  claws: "кігті",
  plates: "наплічники",
  fur: "хутро",
  leaves: "листя",
  stones: "каміння",
  moss: "мох",
  stump: "зламаний стовбур",
  roots: "коріння",
  cape: "короткий плащ",
  "long-cape": "довгий плащ",
  "torn-cape": "подертий плащ",
  pelt: "шкура звіра",
  quiver: "сагайдак",
  backpack: "наплічник",
  banner: "прапор",
  "bat-wings": "крила кажана",
  "feather-wings": "пернаті крила",
  imp: "чортячий",
  bushy: "пухнастий",
  sabre: "шабля",
  sword: "меч",
  greatsword: "дворучний меч",
  axe: "сокира",
  "great-axe": "дворучна сокира",
  mace: "булава",
  club: "дрючок",
  spear: "спис",
  lance: "довгий спис",
  bow: "лук",
  musket: "мушкет",
  rifle: "гвинтівка",
  staff: "посох",
  sickle: "серп",
  pitchfork: "вила",
  "round-shield": "круглий щит",
  "kite-shield": "довгий щит",
  buckler: "кулачний щит",
  pistol: "пістоль",
  dagger: "кинджал",
  lantern: "ліхтар",
  orb: "куля",
};
export const partName = (id: string): string => partNames[id] ?? id;

export const slots: Record<ModelSlotId, string> = {
  skin: "Шкіра",
  hide: "Шерсть",
  hair: "Волосся",
  cloth: "Одяг",
  cloth2: "Другий одяг",
  trim: "Оздоба",
  leather: "Ремені",
  metal: "Сталь",
  metal2: "Бронза",
  wood: "Дерево",
  bone: "Кістка",
  dark: "Темне",
  glow: "Сяйво",
};

export const clips: Partial<Record<ClipName, string>> = {
  idle: "Стоїть",
  walk: "Йде",
  run: "Біжить",
  attack: "Б'є",
  attack2: "Б'є інакше",
  shoot: "Стріляє",
  cheer: "Радіє",
  die: "Падає",
};

export const kinds: Record<ModelRecipe["kind"], string> = {
  infantry: "піхота",
  ranged: "стрільці",
  cavalry: "кіннота",
  flyer: "летючі",
  monster: "чудовиська",
  swarm: "зграя",
  hero: "герой",
};

export interface Slide<T> {
  key: keyof T & string;
  name: string;
  min: number;
  max: number;
  step: number;
}

export const humanSlides: Slide<HumanBuild>[] = [
  { key: "height", name: "Зріст, м", min: 0.5, max: 9, step: 0.05 },
  { key: "bulk", name: "Кремезність", min: 0.6, max: 2.2, step: 0.02 },
  { key: "shoulders", name: "Плечі", min: 0.6, max: 2, step: 0.02 },
  { key: "waist", name: "Талія", min: 0.6, max: 2, step: 0.02 },
  { key: "hips", name: "Стегна", min: 0.6, max: 1.8, step: 0.02 },
  { key: "legs", name: "Довжина ніг", min: 0.6, max: 1.3, step: 0.02 },
  { key: "arms", name: "Довжина рук", min: 0.7, max: 1.7, step: 0.02 },
  { key: "head", name: "Голова", min: 0.5, max: 1.8, step: 0.02 },
  { key: "hands", name: "Кисті", min: 0.7, max: 2.2, step: 0.02 },
  { key: "hunch", name: "Горбатість", min: 0, max: 1, step: 0.02 },
];

export const beastSlides: Slide<BeastBuild>[] = [
  { key: "size", name: "Розмір", min: 0.3, max: 6, step: 0.05 },
  { key: "bulk", name: "Кремезність", min: 0.6, max: 2, step: 0.02 },
  { key: "legs", name: "Ноги", min: 0.5, max: 1.6, step: 0.02 },
  { key: "neck", name: "Шия", min: 0.5, max: 2.2, step: 0.02 },
  { key: "head", name: "Голова", min: 0.5, max: 1.8, step: 0.02 },
  { key: "tail", name: "Хвіст", min: 0, max: 2.5, step: 0.05 },
  { key: "wingSpan", name: "Розмах крил", min: 0.4, max: 2.5, step: 0.05 },
];

export const birdSlides: Slide<BirdBuild>[] = [
  { key: "span", name: "Розмах крил, м", min: 0.4, max: 6, step: 0.05 },
  { key: "bulk", name: "Кремезність", min: 0.6, max: 2, step: 0.02 },
];

export const surfaces: Record<HumanBuild["surface"], string> = {
  skin: "людська шкіра",
  bark: "кора",
  stone: "камінь",
  fur: "хутро",
};

export const species: Record<BeastBuild["species"], string> = {
  horse: "кінь",
  wolf: "вовк",
  hound: "пес",
  bear: "ведмідь",
  boar: "вепр",
  lion: "лев",
  elk: "лось",
  tur: "тур",
  wyrm: "змій",
  rat: "щур",
};

/** Choices of a beast that are lists, with their names. */
export const beastChoices = {
  wings: { name: "Крила", options: { none: "немає", feather: "пернаті", membrane: "шкірясті" } },
  headShape: { name: "Морда", options: { own: "своя", eagle: "орлина", skull: "череп" } },
  horns: {
    name: "Роги",
    options: { none: "немає", short: "короткі", long: "довгі", antlers: "оленячі", crown: "корона" },
  },
  spikes: { name: "Спина", options: { none: "гладка", ridge: "гребінь", quills: "голки", crystals: "кристали" } },
  tack: {
    name: "Збруя",
    options: {
      none: "немає",
      saddle: "сідло",
      caparison: "попона",
      plate: "обладунок",
      ram: "таран",
      gun: "гармата",
      mortar: "мортира",
      bolts: "стрілометна рама",
    },
  },
} as const satisfies {
  [K in "wings" | "headShape" | "horns" | "spikes" | "tack"]: { name: string; options: Record<BeastBuild[K], string> };
};
