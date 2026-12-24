import { type FindResult, shelfOf, type WalletChanges } from "@atlas/shared";
import { useEffect } from "react";
import { sound } from "../sound/player";
import { placeOf } from "../ui/art";
import { Moment } from "../ui/Moment";
import { Price } from "../ui/Resource";
import { FindSign } from "./FindSign";
import { findOf, findRules } from "./finds";

/** What came out of a chest. */
export interface Trove {
  loot: WalletChanges;
  find: FindResult | null;
}

/** A chest opens on the whole screen: the money, and sometimes an old thing with a story. */
export function Treasure({ trove, onClose }: { trove: Trove; onClose: () => void }) {
  const { loot, find } = trove;
  const thing = find && findOf(find.id);
  const shelf = find && shelfOf(find.id, findRules);
  const rare = thing?.weight === 1;
  const chest = placeOf("chest");
  useEffect(() => {
    sound.play(rare ? "horn" : "order", { rate: rare ? 1.25 : 0.8, volume: 0.6 });
    sound.shake(rare ? [30, 40, 30, 40, 90] : [15, 30, 15]);
  }, [rare]);
  return (
    <Moment
      over={!thing ? "Скриня" : rare ? "Рідкісна знахідка!" : find.first ? "Нова знахідка" : "Знахідка"}
      title={thing ? thing.name : "Твоя здобич"}
      art={
        <>
          {chest && <img className="tr-chest" src={chest} alt="" />}
          {thing && (
            <span className="tr-thing">
              <FindSign id={thing.id} />
            </span>
          )}
        </>
      }
      button="Забрати"
      onClose={onClose}
    >
      {thing && find.first && <p className="tr-story">{thing.story}</p>}
      <div className="tr-late">
        <Price of={loot} />
      </div>
      {find && !find.first && (
        <div className="tr-late tr-later">
          <p>
            Така вже є, тож за цю дали <Price of={findRules.again} />
          </p>
        </div>
      )}
      {find?.prize && shelf && (
        <div className="tr-late tr-later">
          <p>Полицю «{shelf.name}» зібрано!</p>
          <Price of={find.prize} />
        </div>
      )}
      {find?.first && !find.prize && shelf && (
        <div className="tr-late tr-later">
          <small>Полиця «{shelf.name}» у щоденнику</small>
        </div>
      )}
    </Moment>
  );
}
