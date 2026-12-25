import { distanceMeters, type LatLng } from "@atlas/shared";
import rules from "../../../../content/world/landmarks.json";
import { Icon } from "../battle3d/icons";
import { far } from "../ui/words";
import type { Landmark } from "./landmarks";
import { Plate } from "./Plate";
import { SealSign } from "./SealSign";

/** A real sight of the city that somebody has touched on the map, or is on the way to. */
export function SightPlate(p: { place: Landmark; own: boolean; here: LatLng | null; onClose: () => void }) {
  const { place, own, here } = p;
  const kind = rules.kinds.find((k) => k.id === place.kind)?.name ?? "";
  const away = here && far(distanceMeters(here, place.at));
  return (
    <Plate
      art={<SealSign kind={place.kind} own={own} size={62} />}
      title={place.name}
      sub={own ? `${kind}. Печатка вже в щоденнику` : `${kind}${away ? `, ${away}` : ""}. Дійдеш, і буде печатка`}
    >
      <button type="button" className="fb-round" aria-label="Закрити" onClick={p.onClose}>
        <Icon name="close" size={18} />
      </button>
    </Plate>
  );
}
