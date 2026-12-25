import { distanceMeters } from "@atlas/shared";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { placeOf } from "../ui/art";
import { far } from "../ui/words";
import type { Around } from "./around";
import { compass, inside, onBorder, type Room } from "./edge";

/** Half of the sign with its horn, and the air around it, pixels. */
const HALF = 45;
/** The diary and the names of the makers of the map lie over the plates. */
const BOOK = 92;
/** A point behind the eye comes back from the screen as another place. */
const SAME_METRES = 60;

/** The way home: a sign at the edge of the map, on the side where the own castle lies out of sight. */
export function Homeward({ map, home, onGo }: { map: MapLibreMap | null; home: Around | null; onGo: () => void }) {
  const sign = useRef<HTMLButtonElement>(null);
  const [away, setAway] = useState(false);
  const [lat, lng] = [home?.at.lat, home?.at.lng];
  useEffect(() => {
    if (!map || lat === undefined || lng === undefined) return setAway(false);
    const at = { lat, lng };
    const turn = () => {
      const { clientWidth: w, clientHeight: h } = map.getContainer();
      const { top = 0, bottom = 0 } = map.getPadding();
      const room: Room = { left: HALF, top: top + HALF, right: w - HALF, bottom: h - bottom - BOOK - HALF };
      const seen = map.project([lng, lat]);
      const real = distanceMeters(map.unproject(seen), at) < SAME_METRES;
      const gone = !(real && inside({ left: 12, top: top - 10, right: w - 12, bottom: h - bottom }, seen));
      setAway(gone);
      const el = sign.current;
      if (!gone || !el) return;
      const angle = compass(map.getCenter(), at) - (map.getBearing() * Math.PI) / 180;
      const { x, y } = onBorder(room, angle);
      el.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
      el.style.setProperty("--way", `${angle.toFixed(3)}rad`);
      // The words make room for the horn when it points down.
      el.toggleAttribute("data-low", Math.cos(angle) < -0.7);
    };
    turn();
    map.on("move", turn);
    map.on("resize", turn);
    return () => {
      map.off("move", turn);
      map.off("resize", turn);
    };
  }, [map, lat, lng]);
  if (!home) return null;
  return (
    <button
      ref={sign}
      type="button"
      className="gh-home"
      data-away={away || undefined}
      tabIndex={away ? 0 : -1}
      aria-hidden={!away}
      aria-label={`Твій замок, ${far(home.metres)}`}
      onClick={onGo}
    >
      <img src={placeOf("castle") ?? ""} alt="" />
      <b>{far(home.metres)}</b>
    </button>
  );
}
