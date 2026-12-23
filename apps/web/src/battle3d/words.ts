import type { FieldEvent, FieldSide, FieldView, OrderProblem, Squad, Stance, StrategyId } from "@atlas/battle/field";
import type { NationId, ResourceId, Terrain, TroopClassId, TroopTraitId } from "@atlas/shared";

/** Everything the battle screen says. */

export const problems: Record<OrderProblem, string> = {
  "battle-over": "Битву скінчено",
  "no-points": "Бракує наказів, зачекай",
  "no-mana": "Бракує мани",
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
  "not-fleeing": "Загін і так тримається",
  "bad-aim": "Сюди не можна",
};

export const doctrines: Record<StrategyId, { name: string; about: string }> = {
  aggressive: { name: "Натиск", about: "Загони самі шукають бою." },
  defensive: { name: "Обережно", about: "Тримають місце, б'ють тих, хто підійшов." },
  "focus-strongest": { name: "Бий сильного", about: "Усі йдуть на найнебезпечнішого." },
  "protect-temporary": { name: "Бережи найманців", about: "Тимчасові загони лишаються позаду." },
};

export const stances: Record<Stance, { name: string; icon: string }> = {
  attack: { name: "Наступ", icon: "attack" },
  defend: { name: "Оборона", icon: "hold" },
  "hold-fire": { name: "Не стріляти", icon: "quiet" },
};

export function doing(s: Squad, foe: string | null): string {
  if (s.status === "fleeing") return "Тікає";
  if (s.status === "gone") return "Утік з поля";
  if (s.status === "dead") return "Загинув";
  if (s.fighting) return foe ? `Б'ється: ${foe}` : "У рукопашній";
  if (s.breaking) return "Ламає стіну";
  if (s.shooting) return foe ? `Стріляє: ${foe}` : "Стріляє";
  if (s.moving) return s.order.kind === "retreat" ? "Відходить" : "На марші";
  if (s.order.kind === "hold") return "Тримає місце";
  return s.stance === "attack" ? "Чекає ворога, рветься в бій" : "Стоїть в обороні";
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
};

export const traits: Record<TroopTraitId, { name: string; about: string }> = {
  brace: { name: "Стіна щитів", about: "Навала спереду розбивається об них." },
  charge: { name: "Навала", about: "Перший удар з розгону вдвічі сильніший." },
  flies: { name: "Летить", about: "Дахи, річки й стіни не перешкода." },
  fear: { name: "Жах", about: "Вороги поруч втрачають дух." },
  sweep: { name: "Широкий замах", about: "Б'є кількох одразу." },
  stalker: { name: "Скрадання", about: "У парку його не видно стрільцям, доки не вдарить." },
  mender: { name: "Цілителі", about: "Лікують найбільше пораненого поруч." },
  breaker: { name: "Стінолом", about: "Паркани й брами ламає вдвічі швидше." },
  fearless: { name: "Безстрашні", about: "Ніколи не тікають." },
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
      return s?.side === side ? about(event.squad, "хитається", "", "bad", "good") : null;
    }
    case "fled":
      return about(event.squad, "тікає!", "ворог тікає", "bad", "good");
    case "rallied":
      return about(event.squad, "знову в строю", "ворог отямився", "good", "bad");
    case "dead":
      return about(event.squad, "загинув до останнього", "ворога знищено", "bad", "good");
    case "clash": {
      if (event.side === "front") return null;
      const s = of(event.b);
      const where = event.side === "rear" ? "у спину" : "у бік";
      return s ? { text: `${s.name}: удар ${where}`, tone: s.side === side ? "bad" : "good", squad: s.id } : null;
    }
    case "breach":
      return {
        text: "Стіну проламано",
        tone: view.structures.find((t) => t.id === event.structure)?.side === side ? "bad" : "good",
        squad: null,
      };
    case "cast":
      return {
        text: `${event.side === side ? "Ти" : "Ворог"}: ${spells[event.spell]?.name ?? event.spell}`,
        tone: event.side === side ? "good" : "bad",
        squad: event.squad,
      };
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

/** "золото 400, дерево 4": resources in a line. */
export const priceText = (price: Partial<Record<ResourceId, number>>): string =>
  Object.entries(price)
    .map(([id, n]) => `${resourceNames[id as ResourceId]} ${n}`)
    .join(", ");
