import type { FieldEvent, FieldSide, FieldView, OrderProblem, Squad, StrategyId } from "@atlas/battle/field";
import type { NationId, ResourceId, Terrain, TroopClassId, TroopTraitId } from "@atlas/shared";

/** Everything the battle screen says. */

export const problems: Record<OrderProblem, string> = {
  "battle-over": "Битву скінчено",
  "no-points": "Бракує наказів, зачекай",
  "no-mana": "Бракує снаги",
  "no-squad": "Спершу вибери загін",
  "not-yours": "Це не твій загін",
  fleeing: "Загін тікає й не чує наказів",
  engaged: "Загін у рукопашній",
  "not-engaged": "Загін і так не б'ється",
  "too-many": "Разом іде щонайбільше 4 загони",
  "too-far": "Задалеко",
  "too-long": "Задовгий шлях",
  "no-target": "Цього ворога вже немає",
  "no-hero": "Поруч немає героя",
  "unknown-spell": "Герой не знає цих чарів",
  "not-fleeing": "Загін і так тримається",
  "bad-aim": "Сюди не можна",
  "no-skill": "Цей загін такого не вміє",
  resting: "Ще не відпочили після минулого разу",
  "nobody-near": "Поруч немає ворога",
};

export const doctrines: Record<StrategyId, { name: string; about: string }> = {
  aggressive: { name: "Натиск", about: "Загони самі шукають бою." },
  defensive: {
    name: "Обережно",
    about: "Чекають на ворога на місці, б'ють тих, хто підійшов. Не прийде ніхто, рушать самі.",
  },
  "focus-strongest": { name: "Бий сильного", about: "Усі йдуть на найнебезпечнішого." },
  "protect-temporary": { name: "Бережи найманців", about: "Тимчасові загони лишаються позаду." },
};

/** What a squad does. Names are of every number and gender, so there are no verbs that would have to agree. */
export function doing(s: Squad, foe: string | null): string {
  if (s.status === "fleeing") return "утеча";
  if (s.status === "gone") return "немає на полі";
  if (s.status === "dead") return "немає в строю";
  if (s.fighting) return s.order.kind === "retreat" ? "відхід" : foe ? `у бою: ${foe}` : "у рукопашній";
  if (s.breaking) return "штурм стіни";
  if (s.order.kind === "retreat") return "відхід";
  if (s.order.kind === "attack") return foe ? `на ворога: ${foe}` : "на ворога";
  if (s.shooting) return foe ? `обстріл: ${foe}` : "обстріл";
  if (s.moving || s.order.kind === "move") return "на марші";
  if (s.order.kind === "hold") return "на місці";
  return s.stance === "attack" ? "наступ" : s.stance === "defend" ? "оборона" : "без стрільби";
}

export const classes: Record<TroopClassId, string> = {
  infantry: "Піхота",
  spears: "Щитоносці",
  ranged: "Стрільці",
  cavalry: "Кіннота",
  flyer: "Летючі",
  monster: "Чудовисько",
  swarm: "Зграя",
  support: "Підмога",
  artillery: "Гармати",
};

export const traits: Record<TroopTraitId, { name: string; about: string }> = {
  brace: { name: "Стіна щитів", about: "Навала спереду розбивається об них." },
  "anti-large": { name: "Проти великих", about: "Кінноту, велетнів і грифонів б'ють у півтора раза сильніше." },
  "anti-infantry": {
    name: "Проти піхоти",
    about: "Тих, хто на двох ногах, і дрібні зграї б'ють у півтора раза сильніше.",
  },
  "anti-air": { name: "Проти летючих", about: "Летючих б'ють у 1,7 раза сильніше й шукають їх першими." },
  "armour-piercing": { name: "Пробивають лати", about: "Більша частина чужого захисту не рахується." },
  shielded: { name: "За щитами", about: "Стріли й кулі спереду шкодять на третину менше." },
  swims: { name: "Плавають", about: "Переходять воду без мосту. Повільно, і у воді їх легше поранити." },
  regrows: { name: "Рани гояться", about: "Самі потроху одужують, навіть у бою." },
  expendable: { name: "Не шкода", about: "Коли вони тікають чи гинуть, інші духу не втрачають." },
  charge: { name: "Навала", about: "Перший удар з розгону вдвічі сильніший." },
  flies: { name: "Летить", about: "Дахи, річки й стіни не перешкода." },
  fear: { name: "Жах", about: "Вороги поруч втрачають дух." },
  sweep: { name: "Широкий замах", about: "Б'є кількох одразу." },
  stalker: { name: "Скрадання", about: "У парку його не видно стрільцям, доки не вдарить." },
  mender: { name: "Цілителі", about: "Лікують найбільше пораненого поруч." },
  breaker: { name: "Стінолом", about: "Паркани й брами ламає вдвічі швидше." },
  fearless: { name: "Безстрашні", about: "Ніколи не тікають." },
};

/** Somebody who is a squad of one. */
export const alone = {
  name: "Сам за загін",
  about: "Одинак: у війську такий лише один. Дужчий за загін, та слабший за військо.",
};

export interface News {
  text: string;
  tone: "good" | "bad" | "plain";
  /** Squad to look at. */
  squad: string | null;
}

/** What is worth telling the player about, out of everything that happened in a tick. */
export function newsOf(
  event: FieldEvent,
  view: FieldView,
  side: FieldSide,
  spells: Record<string, { name: string }>,
  skills: Record<string, { name: string }> = {},
): News | null {
  const of = (id: string) => view.squads.find((s) => s.id === id);
  const about = (id: string, own: string, foe: string, ownTone: News["tone"], foeTone: News["tone"]): News | null => {
    const s = of(id);
    if (!s) return null;
    const mine = s.side === side;
    return { text: `${s.name}: ${mine ? own : foe}`, tone: mine ? ownTone : foeTone, squad: id };
  };
  switch (event.type) {
    case "shaken": {
      const s = of(event.squad);
      return s?.side === side ? about(event.squad, "дух падає!", "", "bad", "good") : null;
    }
    case "fled":
      return about(event.squad, "утеча з поля!", "ворог тікає", "bad", "good");
    case "rallied":
      return about(event.squad, "знову в строю", "ворог отямився", "good", "bad");
    case "dead":
      return about(event.squad, "полягли всі", "ворога знищено", "bad", "good");
    case "clash": {
      if (event.side === "front") return null;
      const s = of(event.b);
      const where = event.side === "rear" ? "у спину" : "у бік";
      // Blows into enemies are named over them on the field; only what hurts is news.
      return s?.side === side ? { text: `${s.name}: удар ${where}`, tone: "bad", squad: s.id } : null;
    }
    case "breach":
      return {
        text: "Стіну проламано",
        tone: view.structures.find((t) => t.id === event.structure)?.side === side ? "bad" : "good",
        squad: null,
      };
    case "cast":
      // The own spells are seen where they fall.
      return event.side === side
        ? null
        : { text: `Ворог: ${spells[event.spell]?.name ?? event.spell}`, tone: "bad", squad: event.squad };
    case "skill": {
      // What friends do is seen on the field; an enemy's skill is news when it is one of ours who feels it.
      const by = of(event.squad);
      const felt = event.foe ? of(event.foe) : undefined;
      return by && by.side !== side && felt
        ? { text: `${by.name}: ${skills[event.skill]?.name ?? event.skill}`, tone: "bad", squad: felt.id }
        : null;
    }
    case "condition":
      return about(
        event.squad,
        event.when === "enemy-near" ? "ворог поруч, іде в бій" : "дух падає, відходить",
        "",
        "plain",
        "plain",
      );
    default:
      return null;
  }
}

export const nations: Record<NationId, string> = {
  volnytsia: "Вольниця",
  kniazivstvo: "Князівство",
  zona: "Зона",
  wild: "Дикі",
};

export const terrains: Record<Terrain, string> = {
  forest: "у лісі",
  water: "біля води",
  meadow: "на луках",
  mountains: "у горах",
  residential: "у дворах",
  industrial: "на промзоні",
  center: "у центрі міста",
};

export const resourceNames: Record<ResourceId, string> = {
  gold: "золото",
  wood: "дерево",
  ore: "руда",
  mercury: "ртуть",
  sulfur: "сірка",
  crystal: "кристали",
  gems: "самоцвіти",
};
