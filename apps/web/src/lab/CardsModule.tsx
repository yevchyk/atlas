import type { Creature, HeroSkill, HeroView, PlayerCard, SquadSlot } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import cogGunner from "../../../../content/creatures/cog-gunner.json";
import mossSentinel from "../../../../content/creatures/moss-sentinel.json";
import willowHealer from "../../../../content/creatures/willow-healer.json";
import { ApiError, api } from "../api";
import { useSession } from "../auth/session";

const creatures = [mossSentinel, willowHealer, cogGunner] as Creature[];
const creatureName = (id: string) => creatures.find((c) => c.id === id)?.name ?? id;
const effectText = (kind: string, value: number) => {
  const pct = `${Math.round(value * 100)}%`;
  switch (kind) {
    case "battle-attack":
      return `атака загону +${pct}`;
    case "battle-defense":
      return `захист загону +${pct}`;
    case "build-cost":
      return `будівлі дешевші на ${pct}`;
    case "build-time":
      return `будівництво швидше на ${pct}`;
    case "view-points":
      return `+${value} точок поруч`;
    default:
      return `${kind} ${value}`;
  }
};
const places = (["front", "back"] as const).flatMap((row) => [0, 1, 2].map((slot) => ({ row, slot })));

export function CardsModule() {
  const session = useSession();
  const loggedIn = session.state.status === "player";
  const [cards, setCards] = useState<PlayerCard[]>([]);
  const [slots, setSlots] = useState<SquadSlot[]>([]);
  const [maxCards, setMaxCards] = useState(3);
  const [message, setMessage] = useState<string | null>(null);
  const [heroes, setHeroes] = useState<{ heroes: HeroView[]; maxHeroes: number; battleLimit: number } | null>(null);
  const [skillBook, setSkillBook] = useState<{
    branches: Array<{ id: string; name: string; description: string }>;
    skills: HeroSkill[];
    tierPoints: number[];
  } | null>(null);

  const load = useCallback(async () => {
    const [c, s, h, k] = await Promise.all([
      api<{ cards: PlayerCard[] }>("/cards"),
      api<{ slots: SquadSlot[]; maxCards: number }>("/squad"),
      api<{ heroes: HeroView[]; maxHeroes: number; battleLimit: number }>("/heroes"),
      api<{
        branches: Array<{ id: string; name: string; description: string }>;
        skills: HeroSkill[];
        tierPoints: number[];
      }>("/heroes/skills"),
    ]);
    setSkillBook(k);
    setCards(c.cards);
    setSlots(s.slots);
    setMaxCards(s.maxCards);
    setHeroes(h);
  }, []);

  const act = async (action: () => Promise<unknown>, done: string) => {
    setMessage(null);
    try {
      await action();
      setMessage(done);
      await load();
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : String(error));
    }
  };

  useEffect(() => {
    if (loggedIn) load().catch((e: Error) => setMessage(e.message));
  }, [loggedIn, load]);

  const cardAt = (row: string, slot: number) => slots.find((s) => s.row === row && s.slot === slot)?.cardId ?? "";
  const place = (row: "front" | "back", slot: number, cardId: string) => {
    const rest = slots.filter((s) => !(s.row === row && s.slot === slot) && s.cardId !== cardId);
    setSlots(cardId ? [...rest, { cardId, row, slot }] : rest);
  };

  const save = async () => {
    setMessage(null);
    try {
      await api("/squad", { method: "PUT", body: { slots } });
      setMessage("Загін збережено.");
    } catch (error) {
      if (!(error instanceof ApiError)) return setMessage(String(error));
      const problems = Array.isArray(error.details.problems) ? (error.details.problems as string[]) : [];
      setMessage(`${error.message}${problems.length ? ` (${problems.join("; ")})` : ""}`);
    }
  };

  const grant = async (creature: string, temporary: boolean) => {
    await api("/dev/cards/grant", { method: "POST", body: { creature, temporary, count: temporary ? 6 : undefined } });
    await load();
  };

  if (!loggedIn) {
    return (
      <div>
        <p className="muted">Картки належать гравцеві. Новий гравець отримує стартовий набір і перший загін.</p>
        {message && <p className="error">{message}</p>}
        <button
          type="button"
          onClick={() =>
            api("/auth/dev-login", { method: "POST" })
              .then(() => session.refresh())
              .catch((e: Error) => setMessage(`Не вдалося увійти: ${e.message}. Запусти pnpm dev.`))
          }
        >
          Увійти як тестовий гравець
        </button>
      </div>
    );
  }

  return (
    <div>
      <p className="muted">
        Постійні картки (найм у замку) мають загін за рівнем картки: 3 істоти + 1 за кожен рівень. Загиблі в бою стають
        пораненими й одужують з часом (швидше з лазаретом у замку) або одразу за золото. Тимчасові (з точок) мають
        скільки є; загиблі зникають назавжди, а без жодної істоти картка зникає. У загін іде стільки карток, скільки
        дозволяє рівень гравця.
      </p>
      <h2>Мої картки</h2>
      <ul>
        {cards.map((card) => (
          <li key={card.id}>
            <strong>{creatureName(card.creatureId)}</strong> — {card.kind === "permanent" ? "постійна" : "тимчасова"},
            рівень {card.level} ({card.xp} XP), загін ×{card.count}
            {card.battleId ? " · у бою" : ""}
            {card.hero ? " · герой" : ""}
            {card.kind === "permanent" && !card.hero && !card.battleId && (
              <>
                {" "}
                <button
                  type="button"
                  onClick={() =>
                    act(() => api("/heroes", { method: "POST", body: { cardId: card.id } }), "Картка стала героєм.")
                  }
                >
                  Зробити героєм
                </button>
              </>
            )}
            {card.wounded > 0 && (
              <>
                {" "}
                · поранених {card.wounded}
                {card.healedAt ? `, усі одужають ${new Date(card.healedAt).toLocaleString("uk-UA")}` : ""}{" "}
                <button
                  type="button"
                  onClick={async () => {
                    setMessage(null);
                    try {
                      await api(`/cards/${card.id}/heal`, { method: "POST" });
                      setMessage("Вилікувано.");
                      await load();
                    } catch (error) {
                      setMessage(error instanceof ApiError ? error.message : String(error));
                    }
                  }}
                >
                  Вилікувати зараз
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <p>
        <button type="button" onClick={() => grant("cog-gunner", true)}>
          + тимчасові стрільці ×6
        </button>{" "}
        <button type="button" onClick={() => grant("moss-sentinel", false)}>
          + постійний вартовий
        </button>
      </p>
      <h2>Герої</h2>
      <p className="muted">
        Будь-яка постійна картка може стати героєм: виходить із загону й веде бій з-за лаштунків. Скільки героїв,
        стільки боїв одночасно (без героя — один). Повернути в загін — через добу; без замку міняти героїв можна раз на
        12 годин.
      </p>
      {heroes && (
        <>
          <p>
            Героїв {heroes.heroes.length} з {heroes.maxHeroes}, боїв одночасно: {heroes.battleLimit}.
          </p>
          <ul>
            {heroes.heroes.map((hero) => (
              <li key={hero.cardId}>
                <strong>{creatureName(hero.creatureId)}</strong> — рівень героя {hero.level} ({hero.xp} XP)
                {hero.battleId ? " · веде бій" : ""}
                {hero.outUntil
                  ? ` · після поразки оговтується до ${new Date(hero.outUntil).toLocaleString("uk-UA")}`
                  : ""}
                , повернути можна після {new Date(hero.returnAfter).toLocaleString("uk-UA")}{" "}
                <button
                  type="button"
                  onClick={() =>
                    act(() => api(`/heroes/${hero.cardId}/return`, { method: "POST" }), "Герой повернувся до карток.")
                  }
                >
                  Повернути в картки
                </button>
                <br />
                <span className="muted">
                  Очок навичок: {hero.freePoints} вільних з {hero.points}.
                  {Object.keys(hero.effects).length > 0 && (
                    <>
                      {" "}
                      Дає:{" "}
                      {Object.entries(hero.effects)
                        .map(([kind, value]) => effectText(kind, value ?? 0))
                        .join(", ")}
                      .
                    </>
                  )}
                </span>
                {skillBook && (
                  <ul className="skills">
                    {skillBook.branches.map((branch) => (
                      <li key={branch.id}>
                        <strong>{branch.name}</strong>:{" "}
                        {skillBook.skills
                          .filter((skill) => skill.branch === branch.id)
                          .map((skill) => (
                            <button
                              key={skill.id}
                              type="button"
                              title={`${skill.description} Рівень гілки ${skill.tier}: потрібно ${skillBook.tierPoints[skill.tier - 1] ?? 0} очок у гілці.`}
                              disabled={hero.freePoints <= 0 || (hero.skills[skill.id] ?? 0) >= skill.maxRank}
                              onClick={() =>
                                act(
                                  () =>
                                    api(`/heroes/${hero.cardId}/skills`, { method: "POST", body: { skill: skill.id } }),
                                  `Вивчено: ${skill.name}.`,
                                )
                              }
                            >
                              {skill.name} {hero.skills[skill.id] ?? 0}/{skill.maxRank}
                            </button>
                          ))}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      <h2>
        Загін ({slots.length} з {maxCards})
      </h2>
      <div className="squad-grid">
        {places.map(({ row, slot }) => (
          <label key={`${row}-${slot}`} className="battle-slot">
            <span className="muted">
              {row === "front" ? "передній" : "задній"}, {slot + 1}
            </span>
            <select value={cardAt(row, slot)} onChange={(e) => place(row, slot, e.target.value)}>
              <option value="">—</option>
              {cards
                .filter((card) => !card.hero)
                .map((card) => (
                  <option key={card.id} value={card.id}>
                    {creatureName(card.creatureId)} ×{card.count}
                    {card.kind === "temporary" ? " (тимч.)" : ""}
                  </option>
                ))}
            </select>
          </label>
        ))}
      </div>
      <p>
        <button type="button" onClick={save}>
          Зберегти загін
        </button>
      </p>
      {message && <p className="notice">{message}</p>}
    </div>
  );
}
