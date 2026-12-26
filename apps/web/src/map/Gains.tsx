import type { LatLng, ResourceId } from "@atlas/shared";
import { type Map as MapLibreMap, Marker } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { signOf } from "../ui/art";
import { fly } from "../ui/fly";
import { amountsInWords } from "../ui/trouble";
import type { Around } from "./around";
import { aside } from "./aside";
import { signHeight } from "./medallions";

/** So long the number flies up after a touch, milliseconds. */
const FLIES_MS = 1_100;

interface Hung {
  marker: Marker;
  button: HTMLButtonElement;
  lift: () => void;
  /** The goods go into the purse. */
  pour: () => void;
}

function hang(map: MapLibreMap, item: Around, here: () => LatLng | null, onTake: () => void): Hung {
  const [id, n] = Object.entries(item.handful ?? {})[0] as [ResourceId, number];
  const button = document.createElement("button");
  button.type = "button";
  button.className = "gh-gain";
  button.setAttribute("aria-label", `${item.title}: взяти ${amountsInWords(item.handful ?? {})}`);
  const [picture, number] = [document.createElement("img"), document.createElement("b")];
  picture.src = signOf(`res-${id}`) ?? "";
  picture.alt = "";
  number.textContent = `+${n}`;
  button.append(picture, number);
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    onTake();
  });
  const marker = new Marker({ element: button, anchor: "bottom" }).setLngLat([item.at.lng, item.at.lat]).addTo(map);
  const lift = () => {
    const up = signHeight(map.getZoom(), item) * 0.8;
    const me = here();
    const on = (p: LatLng) => map.project([p.lng, p.lat]);
    marker.setOffset([me ? aside(on(item.at), on(me), up) : 0, -up]);
  };
  lift();
  map.on("zoom", lift);
  map.on("rotate", lift);
  const pour = () => {
    const purse = document.querySelector(`.ui-wallet [data-goods="${id}"]`);
    fly(button, purse, Array<string>(Math.min(6, n)).fill(picture.src));
  };
  return { marker, button, lift, pour };
}

/** Goods hang over every mill and fair in the circle: one touch, and they are the player's. */
export function Gains(p: {
  map: MapLibreMap | null;
  /** Where the player stands: no bubble hides their face. */
  here: LatLng | null;
  list: readonly Around[];
  /** Keys of the places the player has just emptied: their goods fly into the purse. */
  emptied: ReadonlySet<string>;
  onTake: (item: Around) => void;
}) {
  const { map, list, emptied } = p;
  const take = useRef(p.onTake);
  take.current = p.onTake;
  const here = useRef(p.here);
  here.current = p.here;
  const hung = useRef(new Map<string, Hung>());
  useEffect(() => {
    if (!map) return;
    const wanted = new Map(list.filter((a) => a.kind === "place" && a.open && a.handful).map((a) => [a.key, a]));
    for (const [key, { marker, button, lift, pour }] of hung.current) {
      if (wanted.has(key)) {
        lift();
        continue;
      }
      hung.current.delete(key);
      map.off("zoom", lift);
      map.off("rotate", lift);
      button.disabled = true;
      const taken = emptied.has(key);
      button.classList.add(taken ? "taken" : "gone");
      if (taken) pour();
      setTimeout(() => marker.remove(), FLIES_MS);
    }
    for (const [key, item] of wanted)
      if (!hung.current.has(key))
        hung.current.set(
          key,
          hang(
            map,
            item,
            () => here.current,
            () => take.current(item),
          ),
        );
  }, [map, list, emptied]);
  useEffect(() => {
    const all = hung.current;
    return () => {
      for (const { marker, lift } of all.values()) {
        map?.off("zoom", lift);
        map?.off("rotate", lift);
        marker.remove();
      }
      all.clear();
    };
  }, [map]);
  return null;
}
