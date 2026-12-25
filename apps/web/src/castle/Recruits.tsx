import { type CastleBuildingsView, giftText } from "@atlas/shared";
import { leaderRules } from "../battle3d/data";
import { giftBy } from "../battle3d/online/Skills";
import { portraitOf } from "../battle3d/portraits";
import { Price } from "../ui/Resource";
import { Ring } from "../ui/Ring";
import { many } from "../ui/words";
import "./household.css";

const week = 7;

/** "за 2 тижні" between two newcomers of one kind. */
function pause(perWeek: number): string {
  const days = Math.round(week / perWeek);
  return days % week === 0 ? many(days / week, ["тиждень", "тижні", "тижнів"]) : many(days, ["день", "дні", "днів"]);
}

/** Heroes who wait in the guest house: a face, what only they can do, and the price. */
export function Recruits(p: {
  offers: CastleBuildingsView["recruits"];
  busy?: boolean | undefined;
  onRecruit: (creature: string) => void;
}) {
  const slow = p.offers.find((o) => o.perWeek > 0);
  return (
    <>
      <ul className="hs-heroes">
        {p.offers.map((offer) => {
          const leader = leaderRules.cards[offer.creature];
          const gift = giftBy(leader?.gift);
          return (
            <li key={offer.creature} className="ui-slot">
              <Ring url={leader && portraitOf(leader.model)} side="own" />
              <div>
                <b>{offer.name}</b>
                {gift && <small>{giftText(gift, 1)}</small>}
                <Price of={offer.cost} />
              </div>
              <button
                type="button"
                className="fb-main"
                disabled={p.busy || offer.available < 1}
                onClick={() => p.onRecruit(offer.creature)}
              >
                {offer.available < 1 ? "Ще в дорозі" : "Найняти"}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="fb-hint">
        Кожен герой веде ще одну битву водночас.{slow && ` Нові приходять раз на ${pause(slow.perWeek)}.`}
      </p>
    </>
  );
}
