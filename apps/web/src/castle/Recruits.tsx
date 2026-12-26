import { type Balances, type CastleBuildingsView, giftText } from "@atlas/shared";
import { leaderRules } from "../battle3d/data";
import { giftBy } from "../battle3d/online/Skills";
import { portraitOf } from "../battle3d/portraits";
import { Lack, lacking, Price } from "../ui/Resource";
import { Ring } from "../ui/Ring";
import { many, until } from "../ui/words";
import "./household.css";

const week = 7;

/** "раз на 3 дні" between two newcomers of one kind. */
function pause(perWeek: number): string {
  const days = Math.round(week / perWeek);
  if (days === week) return "тиждень";
  return days % week === 0 ? many(days / week, ["тиждень", "тижні", "тижнів"]) : many(days, ["день", "дні", "днів"]);
}

/** Heroes who wait in the guest house: a face, what only they can do, and the price. */
export function Recruits(p: {
  offers: CastleBuildingsView["recruits"];
  /** Null: not known yet, so nothing is said to be missing. */
  purse: Balances | null;
  busy?: boolean | undefined;
  onRecruit: (creature: string) => void;
}) {
  const slow = p.offers.find((o) => o.perWeek > 0);
  const short = [...new Set(p.offers.flatMap((o) => (o.available > 0 ? lacking(p.purse, o.cost) : [])))];
  return (
    <>
      <ul className="hs-heroes">
        {p.offers.map((offer) => {
          const leader = leaderRules.cards[offer.creature];
          const gift = giftBy(leader?.gift);
          return (
            <li key={offer.creature}>
              <Ring url={leader && portraitOf(leader.model)} side="own" />
              <div>
                <b>{offer.name}</b>
                {gift && <small>{giftText(gift, 1)}</small>}
              </div>
              <Price of={offer.cost} purse={p.purse} />
              {offer.available < 1 ? (
                <small className="hs-next">
                  {offer.next ? `Наступний ${until(Date.parse(offer.next) - Date.now())}` : "Ще в дорозі"}
                </small>
              ) : (
                <button
                  type="button"
                  className="fb-main"
                  disabled={p.busy || lacking(p.purse, offer.cost).length > 0}
                  onClick={() => p.onRecruit(offer.creature)}
                >
                  Найняти
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <Lack of={short} />
      <p className="fb-hint">
        Кожен герой веде ще одну битву водночас.{slow && ` Нові приходять раз на ${pause(slow.perWeek)}.`}
      </p>
    </>
  );
}
