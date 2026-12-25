import type { BandNews } from "@atlas/battle/field";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Moment } from "../ui/Moment";
import { drillText, traitOf } from "./band";
import type { Roster } from "./data";
import { Icon } from "./icons";

/** A squad has earned a name: from now on it is somebody. A line with its face, the whole story by a touch. */
export function Named({ news, known }: { news: readonly BandNews[]; known: Roster }) {
  const [open, setOpen] = useState(false);
  const named = news.filter((n) => n.what === "named");
  const [band] = named;
  if (!band) return null;
  const url = known.portraits[band.troop];
  const traits = band.traits.flatMap((id) => traitOf(id) ?? []);
  return (
    <>
      <button type="button" className="ui-panel fb-named" onClick={() => setOpen(true)}>
        {url && <img src={url} alt="" />}
        <span>
          <small>{named.length > 1 ? `Загони дістали імена: ${named.length}` : "Загін дістав ім'я"}</small>
          <b>{band.name}</b>
        </span>
        <Icon name="next" size={18} />
      </button>
      {open &&
        // Outside of the page of the result: its own rules for headings do not belong to a moment.
        createPortal(
          <div className="fb" style={{ background: "none" }}>
            <Moment
              over="Загін дістав ім'я"
              title={band.name}
              art={url && <img className="mm-face" src={url} alt="" />}
              onClose={() => setOpen(false)}
            >
              <p>{known.troops[band.troop]?.name}. Про цей бій вони розповідатимуть онукам.</p>
              {traits.map((trait) => (
                <p key={trait.id}>{`${trait.name}: ${drillText(trait.gives)}`}</p>
              ))}
              <p>Загін ростиме з кожною битвою. Втратити його можна лише раз.</p>
              {named.length > 1 && (
                <p>
                  Імена мають і{" "}
                  {named
                    .slice(1)
                    .map((n) => `«${n.name}»`)
                    .join(", ")}
                </p>
              )}
            </Moment>
          </div>,
          document.body,
        )}
    </>
  );
}
