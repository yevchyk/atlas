import type { PublicCastleView } from "@atlas/shared";
import castleRules from "../../../../content/castle/rules.json";
import "../battle3d/online/wild.css";

const SHOWN = 3;
const far = (metres: number) =>
  metres < 1000 ? `${Math.round(metres / 10) * 10} м` : `${(metres / 1000).toFixed(1)} км`;

/** Castles around the player and the way to their walls. The server checks the distance again. */
export function CastlesNearby({ castles }: { castles: readonly PublicCastleView[] }) {
  const near = [...castles].sort((a, b) => a.distance - b.distance).slice(0, SHOWN);
  if (near.length === 0) return null;
  return (
    <section className="wild-near">
      <h2>Замки поруч</h2>
      <ul>
        {near.map((c) => (
          <li key={c.id}>
            <span className={`lair-mark castle-mark ${c.mine ? "mine" : ""}`} aria-hidden="true">
              ♜
            </span>
            <div>
              <b>{c.mine ? "Твій замок" : c.ownerName}</b>
              <small>{far(c.distance)} звідси</small>
            </div>
            {c.mine ? (
              <a href="#/battles/fort">Укріпити</a>
            ) : c.distance <= castleRules.siege.radiusMeters ? (
              <a href={`#/battles/castle/${c.id}`}>Облога</a>
            ) : (
              <small>Підійди ближче</small>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
