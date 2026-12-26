import { distanceMeters, type LatLng, type PlayerNation } from "@atlas/shared";
import rules from "../../../../content/world/landmarks.json";
import { Icon } from "../battle3d/icons";
import { compass } from "./edge";
import { GuardLine } from "./GuardLine";
import type { Landmark } from "./landmarks";
import { Plate } from "./Plate";
import { inCircle, way } from "./reach";
import { SealSign } from "./SealSign";
import { Tale } from "./Tale";
import { Toward } from "./Toward";
import type { Guards } from "./useGuards";

/** A real sight of the city that somebody has touched on the map, or is on the way to. */
export function SightPlate(p: {
  place: Landmark;
  own: boolean;
  here: LatLng | null;
  guards: Guards;
  side: PlayerNation | null;
  onClose: () => void;
}) {
  const { place, own, here, guards, side } = p;
  const kind = rules.kinds.find((k) => k.id === place.kind)?.name ?? "";
  const metres = here && distanceMeters(here, place.at);
  const away = metres && way(metres);
  const near = metres !== null && inCircle(metres);
  const guard = guards.at.get(place.id);
  return (
    <Plate
      art={<SealSign kind={place.kind} own={own} size={62} />}
      title={place.name}
      sub={
        <>
          {!own && here && !near && <Toward by={compass(here, place.at)} />}
          {own ? `${kind}. Печатка вже в щоденнику` : `${away ? `${away}, ` : "Дійди, "}і буде печатка`}
        </>
      }
    >
      <button type="button" className="fb-round" aria-label="Закрити" onClick={p.onClose}>
        <Icon name="close" size={18} />
      </button>
      {/* The key of the guard stays under the thumb, whatever the book has to tell. */}
      <Tale place={place} quiet={guard !== undefined} />
      {guard !== undefined && side && (
        <GuardLine key={place.id} place={place} guard={guard} own={side} near={near} onMet={guards.meet} />
      )}
    </Plate>
  );
}
