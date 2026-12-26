import { type Guard, guardCall, type PlayerNation } from "@atlas/shared";
import { useCallback, useEffect, useState } from "react";
import { server } from "../battle3d/online/api";
import { refreshWallet } from "../economy/wallet";
import { tellWhere } from "../location/report";
import { sound } from "../sound/player";
import { Price } from "../ui/Resource";
import { troubleText } from "../ui/trouble";
import { GuardSign } from "./GuardSign";
import { type GuardAct, guardRules, guardWords } from "./guards";
import type { Landmark } from "./landmarks";
import type { Guards } from "./useGuards";
import "./guard.css";

const keys: Record<GuardAct, string> = { change: "Змінити", stand: "Поставити", raise: "Підсилити" };

interface Props {
  place: Landmark;
  /** Who stands there, as the map knows it. */
  guard: Guard | null;
  own: PlayerNation;
  /** The player is there: they see it with their own eyes and can do something about it. */
  near: boolean;
  onMet: Guards["meet"];
}

/** Who stands guard at a sight, and the key to change it. */
export function GuardLine({ place, guard, own, near, onMet }: Props) {
  const { id } = place;
  /** Times to stand today; null until the server has told how it is there. */
  const [left, setLeft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const meet = useCallback(async () => {
    try {
      await tellWhere();
      const there = await server.sight(id);
      if (there.problem) return setSaid(there.problem);
      onMet(id, there.guard);
      setLeft(there.left);
      setSaid(null);
    } catch (error) {
      setSaid(troubleText(error));
    }
  }, [id, onMet]);
  useEffect(() => {
    if (near) void meet();
  }, [near, meet]);

  const stand = async () => {
    setBusy(true);
    try {
      await tellWhere();
      const { after, left: more } = await server.stand(id);
      sound.play("order", { rate: 0.7, volume: 0.7 });
      sound.shake(40);
      onMet(id, after, true);
      setLeft(more);
      setSaid(null);
      void refreshWallet();
    } catch (error) {
      setSaid(troubleText(error));
      // Somebody may have been faster.
      void server.sight(id).then(
        (there) => onMet(id, there.guard),
        () => undefined,
      );
    }
    setBusy(false);
  };

  return (
    <GuardRow
      {...{ guard, own, near, said }}
      call={guard && near ? guardCall(place, guard, own, Date.now(), guardRules) : null}
      left={left ?? 1}
      busy={busy || left === null}
      href={`#/battles/guard/${encodeURIComponent(id)}`}
      onAct={() => void stand()}
    />
  );
}

/** The row itself: who stands there, a word about it, one key. A battle is a page of its own, at `href`. */
export function GuardRow(p: {
  guard: Guard | null;
  own: PlayerNation;
  near: boolean;
  left: number;
  said?: string | null;
  /** What those who stand there say to whoever has come. */
  call?: string | null;
  busy?: boolean;
  href?: string;
  onAct: (act: GuardAct) => void;
}) {
  const { guard, own, said, href } = p;
  const { say, about, act } = guardWords(guard, own, p.near, p.left);
  return (
    <div className="gd">
      {guard ? (
        // A new pennant goes up its pole.
        <GuardSign key={`${guard.nation}${guard.strength}`} guard={guard} own={guard.nation === own} size={34} />
      ) : (
        <span className="gd-sign none" />
      )}
      <p>
        <b>{say}</b>
        <small role={said ? "alert" : undefined}>{said ?? about}</small>
        {p.call && !said && <q>{p.call}</q>}
      </p>
      {act === "change" && href ? (
        <a className="fb-main" href={href}>
          {keys.change}
        </a>
      ) : (
        act && (
          <button type="button" className="fb-main" disabled={p.busy} onClick={() => p.onAct(act)}>
            {keys[act]}
            {act !== "change" && <Price of={guardRules[act]} sign={act === "stand" ? "+" : ""} />}
          </button>
        )
      )}
    </div>
  );
}
