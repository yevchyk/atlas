import { distanceMeters, type LatLng } from "@atlas/shared";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";

/**
 * The player on the map: a painted traveller with a red scarf instead of a dot. They walk while the
 * position moves and unfold a map when it stops. Behind them poppies bloom along the way and shed
 * within a minute and a half.
 *
 * The trail lives only in this tab's memory for those 90 seconds: it is never stored or sent anywhere
 * (no movement tracks, CLAUDE.md rule 7).
 */

const spriteUrls = import.meta.glob<string>("../../../../assets/map/sprites/traveller-*.png", {
  eager: true,
  query: "?url",
  import: "default",
});
const spriteUrl = (name: string) =>
  Object.entries(spriteUrls).find(([path]) => path.endsWith(`/${name}.png`))?.[1] ?? "";

/** A trail poppy lives this long, in ms. */
export const poppyLifeMs = 90_000;
/** A new poppy every this many metres walked. */
const poppyEveryMeters = 7;
/** Poppies grow a little to the side of the path, alternating sides. */
const poppySideMeters = 1.6;
const poppyStamps = ["poppy-1", "poppy-2", "poppy-4", "poppy-1", "poppy-2"];

interface Poppy {
  lng: number;
  lat: number;
  born: number;
  stamp: string;
}

/** Opacity of a poppy of the given age: blooms quickly, holds, then sheds. */
export function poppyOpacity(ageMs: number): number {
  if (ageMs < 0 || ageMs >= poppyLifeMs) return 0;
  const grow = Math.min(1, ageMs / 1_500);
  const shed = Math.min(1, (poppyLifeMs - ageMs) / 20_000);
  return Math.min(grow, shed);
}

export interface Traveller {
  element: HTMLElement;
  /** Call with every new position of the player. */
  moveTo(position: LatLng): void;
  remove(): void;
}

export function createTraveller(map: MapLibreMap): Traveller {
  const element = document.createElement("div");
  element.className = "player-traveller";
  element.title = "Ти тут";
  const img = document.createElement("img");
  img.alt = "";
  img.src = spriteUrl("traveller-map");
  element.appendChild(img);

  let last: LatLng | null = null;
  let lastPoppy: LatLng | null = null;
  let movedAt = 0;
  let frame = 0;
  let side = 1;
  const poppies: Poppy[] = [];

  if (!map.getSource("trail")) {
    map.addSource("trail", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({
      id: "trail",
      type: "symbol",
      source: "trail",
      minzoom: 15,
      layout: {
        "icon-image": ["get", "i"],
        "icon-size": ["interpolate", ["exponential", 2], ["zoom"], 15, 0.03, 17, 0.1],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "icon-anchor": "bottom",
      },
      paint: { "icon-opacity": ["get", "o"] },
    });
  }

  const publish = (now: number) => {
    while (poppies.length > 0 && now - (poppies[0]?.born ?? now) >= poppyLifeMs) poppies.shift();
    (map.getSource("trail") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: poppies.map((p) => ({
        type: "Feature",
        properties: { i: `stamp-${p.stamp}`, o: poppyOpacity(now - p.born) },
        geometry: { type: "Point", coordinates: [p.lng, p.lat] },
      })),
    });
  };

  // Walk cycle and poppy fading: a few cheap updates a second.
  const timer = window.setInterval(() => {
    const now = Date.now();
    const walking = now - movedAt < 2_500;
    frame = (frame + 1) % 2;
    const want = walking ? (frame === 0 ? "traveller-walk-1" : "traveller-walk-2") : "traveller-map";
    const url = spriteUrl(want);
    if (url && img.getAttribute("src") !== url) img.src = url;
    if (poppies.length > 0) publish(now);
  }, 300);

  return {
    element,
    moveTo(position) {
      const now = Date.now();
      if (last && distanceMeters(last, position) > 0.8) {
        movedAt = now;
        const dLng = position.lng - last.lng;
        const dLat = position.lat - last.lat;
        // Painted facing right: mirror when heading west.
        img.style.transform = dLng < 0 ? "scaleX(-1)" : "";
        if (!lastPoppy || distanceMeters(lastPoppy, position) >= poppyEveryMeters) {
          // Step to the side of the direction of travel.
          const len = Math.hypot(dLng, dLat) || 1;
          const metresPerDegLat = 111_320;
          const metresPerDegLng = metresPerDegLat * Math.cos((position.lat * Math.PI) / 180);
          side = -side;
          poppies.push({
            lng: last.lng + ((-dLat / len) * poppySideMeters * side) / metresPerDegLng,
            lat: last.lat + ((dLng / len) * poppySideMeters * side) / metresPerDegLat,
            born: now,
            stamp: poppyStamps[poppies.length % poppyStamps.length] ?? "poppy-1",
          });
          lastPoppy = position;
          publish(now);
        }
      }
      last = position;
    },
    remove() {
      window.clearInterval(timer);
      poppies.length = 0;
      publish(Date.now());
      element.remove();
    },
  };
}
