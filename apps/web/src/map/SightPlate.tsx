import { distanceMeters, type LatLng } from "@atlas/shared";
import rules from "../../../../content/world/landmarks.json";
import { Icon } from "../battle3d/icons";
import { compass } from "./edge";
import type { Landmark } from "./landmarks";
import { Plate } from "./Plate";
import { inCircle, way } from "./reach";
import { SealSign } from "./SealSign";
import { Tale } from "./Tale";
import { Toward } from "./Toward";

/** A real sight of the city that somebody has touched on the map, or is on the way to. */
export function SightPlate(p: { place: Landmark; own: boolean; here: LatLng | null; onClose: () => void }) {
  const { place, own, here } = p;
  const kind = rules.kinds.find((k) => k.id === place.kind)?.name ?? "";
  const metres = here && distanceMeters(here, place.at);
  const away = metres && way(metres);
  return (
    <Plate
      art={<SealSign kind={place.kind} own={own} size={62} />}
      title={place.name}
      sub={
        <>
          {!own && here && metres && !inCircle(metres) && <Toward by={compass(here, place.at)} />}
          {own ? `${kind}. Печатка вже в щоденнику` : `${away ? `${away}, ` : "Дійди, "}і буде печатка`}
        </>
      }
    >
      <button type="button" className="fb-round" aria-label="Закрити" onClick={p.onClose}>
        <Icon name="close" size={18} />
      </button>
      <Tale place={place} />
    </Plate>
  );
}
