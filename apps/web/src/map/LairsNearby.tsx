import { cellOf, cellSteps, distanceMeters, type LatLng, type NearbyObjectView } from "@atlas/shared";
import timing from "../../../../content/battle/timing.json";
import "../battle3d/online/wild.css";

const SHOWN = 3;
const names = ["Мале лігво", "Лігво", "Велике лігво"];

function near(from: LatLng, to: LatLng): boolean {
  try {
    return cellSteps(cellOf(from), cellOf(to)) <= timing.startMaxCellSteps;
  } catch {
    // Too far even to measure in cells.
    return false;
  }
}

/** Lairs around the player and the way into a battle at those they stand near. The server checks the place again. */
export function LairsNearby({ objects, position }: { objects: readonly NearbyObjectView[]; position: LatLng }) {
  const lairs = objects
    .filter((o) => o.kind === "lair")
    .map((o) => ({ ...o, far: distanceMeters(position, o), open: near(position, o) }))
    .sort((a, b) => a.far - b.far)
    .slice(0, SHOWN);
  if (lairs.length === 0) return null;
  return (
    <section className="wild-near">
      <h2>Лігва поруч</h2>
      <ul>
        {lairs.map((l) => (
          <li key={l.id}>
            <span className={`lair-mark lair-${Math.min(3, l.level)}`} aria-hidden="true">
              {l.level}
            </span>
            <div>
              <b>{names[l.level - 1] ?? names.at(-1)}</b>
              <small>
                {l.far < 1000 ? `${Math.round(l.far / 10) * 10} м` : `${(l.far / 1000).toFixed(1)} км`} звідси
              </small>
            </div>
            {l.open ? (
              <a href={`#/battles/lair/${encodeURIComponent(l.id)}`}>Напасти</a>
            ) : (
              <small>Підійди ближче</small>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
