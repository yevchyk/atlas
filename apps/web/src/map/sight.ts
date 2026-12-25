import { distanceMeters, type LatLng } from "@atlas/shared";
import type { Map as MapLibreMap } from "maplibre-gl";

/** The map as it was left: the way it was looked at, and a picture of it. Only in memory, gone with the page. */
interface Sight {
  at: LatLng;
  zoom: number;
  bearing: number;
  pitch: number;
  picture: HTMLCanvasElement;
}

let last: Sight | null = null;
/** A picture is good for those who have hardly moved, metres. */
const same = 25;

/** The streets are here, and the houses that are built on them. */
const whole = (map: MapLibreMap): boolean =>
  map.getSource("openmaptiles") !== undefined &&
  map.areTilesLoaded() &&
  (map.getPitch() === 0 || map.getLayer("city") !== undefined);

/** Before the map goes: what it shows now. */
export function remember(map: MapLibreMap): void {
  // Half of the streets is no picture; the one from before may still be good.
  if (!whole(map)) return;
  const from = map.getCanvas();
  // Sharp screens hold more dots than a passing glance needs. The page is gone already, so its size cannot be asked.
  const less = Math.min(1, 1.5 / window.devicePixelRatio);
  const picture = document.createElement("canvas");
  [picture.width, picture.height] = [Math.round(from.width * less), Math.round(from.height * less)];
  const paper = picture.getContext("2d");
  if (!paper || picture.width === 0 || picture.height === 0) return;
  // What is drawn stays readable only until the end of this very task.
  map.redraw();
  paper.drawImage(from, 0, 0, picture.width, picture.height);
  const { lat, lng } = map.getCenter();
  last = { at: { lat, lng }, zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), picture };
}

/** The last sight, when the new map would show the same place. */
export function recall(center: LatLng, pitch: number): Sight | null {
  return last && last.pitch > 0 === pitch > 0 && distanceMeters(last.at, center) < same ? last : null;
}

/** Lays the picture over the empty streets, under everything that stands on the map, until they have come. */
export function cover(map: MapLibreMap, { picture }: Sight): void {
  picture.className = "map-last";
  picture.ariaHidden = "true";
  picture.style.opacity = "1";
  map.getCanvas().after(picture);
  const lift = () => {
    clearTimeout(late);
    map.off("render", look);
    picture.style.opacity = "0";
    setTimeout(() => picture.remove(), 500);
  };
  // Without a network the streets never come.
  let late = setTimeout(lift, 6000);
  // The houses are the last to come: they are built when their streets are here.
  const look = () => {
    if (!whole(map)) return;
    map.off("render", look);
    clearTimeout(late);
    late = setTimeout(lift, 700);
  };
  map.on("render", look);
  // Whoever moves the map looks at the map and not at its picture.
  for (const by of ["dragstart", "zoomstart", "rotatestart", "pitchstart"] as const)
    map.once(by, (event) => event.originalEvent && lift());
}
