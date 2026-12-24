import { sceneOf } from "../ui/art";
import "../battle3d/battle3d.css";
import "../town3d/town.css";

/** The gate of the castle, while the town behind it is being built. */
export function TownWait({ share }: { share: number }) {
  return (
    <div className="town-wait" role="status">
      <img src={sceneOf("castle") ?? undefined} alt="" />
      <p>Заходимо у місто…</p>
      <span className="fb-bar">
        <i style={{ width: `${Math.round(share * 100)}%` }} />
      </span>
    </div>
  );
}
