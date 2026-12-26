import { giftText, type PlayerCard } from "@atlas/shared";
import { useEffect } from "react";
import { leaderRules } from "../battle3d/data";
import { nameOf } from "../battle3d/online/Leaders";
import { giftBy } from "../battle3d/online/Skills";
import { portraitOf } from "../battle3d/portraits";
import { sound } from "../sound/player";
import { Moment } from "../ui/Moment";

export interface Hired {
  card: PlayerCard;
  /** Whether there was room for one more hero. */
  leads: boolean;
}

/** Somebody has come to lead: a face, a name, and what only they can do. */
export function NewHero({ card, leads, kind, onClose }: Hired & { kind: string; onClose: () => void }) {
  const leader = leaderRules.cards[card.creatureId];
  const gift = giftBy(leader?.gift);
  const face = leader && portraitOf(leader.model);
  useEffect(() => sound.play("horn"), []);
  return (
    <Moment
      over="До тебе прийшов новий герой"
      title={nameOf(card)}
      art={face && <img className="mm-face" src={face} alt="" />}
      onClose={onClose}
    >
      <p>{kind}</p>
      {gift && <p>{`${gift.name}: ${giftText(gift, 1)}`}</p>}
      <p>
        {leads
          ? "Уже у «Війську». Відтепер можна вести ще одну битву водночас."
          : "Героїв уже досить, змінити їх можна у «Війську»."}
      </p>
    </Moment>
  );
}
