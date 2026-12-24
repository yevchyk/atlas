import type { BandNews } from "@atlas/battle/field";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Moment } from "../ui/Moment";
import { drillText, traitOf } from "./band";
import type { Roster } from "./data";

const key = "atlas.named";
/** The page has to be read first: who won, and at what price. */
const WAIT = 1600;

/** Whether this name has not been celebrated on this device yet. An old battle opened again stays quiet. */
function isNews(name: string): boolean {
  try {
    const told = JSON.parse(localStorage.getItem(key) ?? "[]") as string[];
    if (told.includes(name)) return false;
    localStorage.setItem(key, JSON.stringify([...told, name].slice(-60)));
    return true;
  } catch {
    return false;
  }
}

/** A squad has earned a name: from now on it is somebody, and can be lost only once. */
export function NamedMoment({ news, known }: { news: readonly BandNews[]; known: Roster }) {
  const [band, setBand] = useState<BandNews | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setBand(news.find((n) => n.what === "named" && isNews(n.name)) ?? null), WAIT);
    return () => clearTimeout(timer);
  }, [news]);
  if (!band) return null;
  const url = known.portraits[band.troop];
  // Outside of the page of the result: its own rules for headings do not belong to a moment.
  return createPortal(
    <div className="fb" style={{ background: "none" }}>
      <Moment
        over="Загін дістав ім'я"
        title={band.name}
        art={url && <img className="mm-face" src={url} alt="" />}
        onClose={() => setBand(null)}
      >
        <p>{known.troops[band.troop]?.name}. Про цей бій вони розповідатимуть онукам.</p>
        {band.traits.flatMap((id) => {
          const trait = traitOf(id);
          return trait ? [<p key={id}>{`${trait.name}: ${drillText(trait.gives)}`}</p>] : [];
        })}
        <p>Загін ростиме з кожною битвою. Втратити його можна лише раз.</p>
      </Moment>
    </div>,
    document.body,
  );
}
