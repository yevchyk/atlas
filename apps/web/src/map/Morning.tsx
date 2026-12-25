import { useEffect, useState } from "react";
import { server } from "../battle3d/online/api";
import type { Last } from "../battle3d/online/Night";
import { sceneOf } from "../ui/art";
import { Price } from "../ui/Resource";
import { nights } from "../ui/words";
import "./morning.css";

/** What happened at the castle while the player slept, until they have taken what it brought. */
export function useMorning(): Last | null {
  const [last, setLast] = useState<Last | null>(null);
  useEffect(() => {
    let gone = false;
    const ask = () => {
      if (document.hidden) return;
      server.night().then(
        (night) => !gone && setLast(night.last && !night.last.seen ? night.last : null),
        () => undefined,
      );
    };
    ask();
    // The phone lay open all night, or was taken out of the pocket in the morning.
    document.addEventListener("visibilitychange", ask);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", ask);
    };
  }, []);
  return last;
}

/** The first thing over the map in the morning. */
export function Morning({ last }: { last: Last }) {
  return (
    <a className={`fb-panel gm ${last.won ? "" : "lost"}`} href="#/battles/night">
      <img src={sceneOf(last.won ? `victory-${last.nation}` : "defeat") ?? ""} alt="" />
      <span>
        <b>{last.won ? "Замок вистояв!" : "Орда в замку!"}</b>
        <small>
          {last.horde}
          {last.held > 1 && `, ${nights(last.held)} поспіль`}
        </small>
        {Object.keys(last.loot).length > 0 && <Price of={last.loot} />}
      </span>
      <i className="fb-main">Глянути</i>
    </a>
  );
}
