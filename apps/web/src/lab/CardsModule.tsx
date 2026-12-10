import type { Creature, PlayerCard, SquadSlot } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import cogGunner from "../../../../content/creatures/cog-gunner.json";
import mossSentinel from "../../../../content/creatures/moss-sentinel.json";
import willowHealer from "../../../../content/creatures/willow-healer.json";
import { ApiError, api } from "../api";
import { useSession } from "../auth/session";

const creatures = [mossSentinel, willowHealer, cogGunner] as Creature[];
const creatureName = (id: string) => creatures.find((c) => c.id === id)?.name ?? id;
const places = (["front", "back"] as const).flatMap((row) => [0, 1, 2].map((slot) => ({ row, slot })));

export function CardsModule() {
  const session = useSession();
  const loggedIn = session.state.status === "player";
  const [cards, setCards] = useState<PlayerCard[]>([]);
  const [slots, setSlots] = useState<SquadSlot[]>([]);
  const [maxCards, setMaxCards] = useState(3);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [c, s] = await Promise.all([
      api<{ cards: PlayerCard[] }>("/cards"),
      api<{ slots: SquadSlot[]; maxCards: number }>("/squad"),
    ]);
    setCards(c.cards);
    setSlots(s.slots);
    setMaxCards(s.maxCards);
  }, []);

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
              {cards.map((card) => (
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
