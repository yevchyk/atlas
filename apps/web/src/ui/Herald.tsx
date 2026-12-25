import { useEffect, useRef, useSyncExternalStore } from "react";
import { listen, type News, next, now } from "./news";
import { Price } from "./Resource";
import "./herald.css";

/** Long enough to read; what can be opened waits longer. */
const HOLD_MS = 4_500;
const OPEN_MS = 9_000;
const BEAT_MS = 250;
/** A touch meant for what was there before the strip came down is not a touch of the strip. */
const LANDED_MS = 600;

/** The second shelf of the purse: good news comes down, waits and goes. Nothing under the finger moves or stops. */
export function Herald() {
  const news = useSyncExternalStore(listen, now);
  return news && <Strip key={news.id ?? news.say} news={news} />;
}

function Strip({ news }: { news: News }) {
  const { open } = news;
  const seen = useRef(0);
  useEffect(() => {
    // In a pocket or behind an open page nobody reads it.
    const timer = setInterval(() => {
      if (document.hidden || document.querySelector("dialog[open]")) return;
      seen.current += BEAT_MS;
      if (seen.current >= (open ? OPEN_MS : HOLD_MS)) next();
    }, BEAT_MS);
    return () => clearInterval(timer);
  }, [open]);
  const words = (
    <>
      <i>{news.sign}</i>
      <span role="status">
        <b>{news.say}</b>
        {news.about && <small>{news.about}</small>}
      </span>
      {news.gains && Object.keys(news.gains).length > 0 && <Price of={news.gains} sign="+" />}
    </>
  );
  return open ? (
    <button
      type="button"
      className="ui-herald"
      onClick={() => {
        if (seen.current < LANDED_MS) return;
        next();
        open();
      }}
    >
      {words}
    </button>
  ) : (
    <div className="ui-herald">{words}</div>
  );
}
