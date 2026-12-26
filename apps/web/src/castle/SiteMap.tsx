import { distanceMeters, type LatLng } from "@atlas/shared";
import { LngLatBounds, type Map as MapLibreMap, Marker } from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import { GameMap } from "../map/GameMap";
import { rankOf, readLandmarks } from "../map/landmarks";
import { addWay, setWay } from "../map/medallions";
import { placeOf } from "../ui/art";
import { far } from "../ui/words";
import { streetAt, streetsOf } from "./sites";
import "../map/home.css";
import "./sites.css";

/** What the city calls a place: its street, and a sight next to it. */
export interface SiteName {
  street: string | null;
  near: string | null;
}

/** Small streets have their names only on the close tiles of the map. */
const CLOSE = 14;
/** A sight so far away is still next door. Only the great ones: a museum tells where it is, a figure on a corner does not. */
const NEXT_DOOR_M = 200;
const GREAT = 2;

function nameOf(map: MapLibreMap, at: LatLng): SiteName {
  const lines = map.querySourceFeatures("openmaptiles", { sourceLayer: "transportation_name" });
  const sights = readLandmarks(map)
    .filter((l) => rankOf(l.kind) >= GREAT)
    .map((l) => ({ name: l.name, metres: distanceMeters(l.at, at) }))
    .filter((l) => l.metres <= NEXT_DOOR_M)
    .sort((a, b) => a.metres - b.metres);
  return { street: streetAt(at, streetsOf(lines as never)), near: sights[0]?.name ?? null };
}

/** How much of the page the card takes, pixels: from below, or from the right when it stands at the side. */
export interface Room {
  bottom: number;
  right: number;
}

/** The streets around the player with the places where their castle may stand. A touch on one of them chooses it. */
export function SiteMap(p: {
  here: LatLng;
  face: string | null;
  sites: readonly LatLng[];
  /** Which of them is chosen. */
  at: number;
  /** Where the castle stands now, when it is moved. */
  old?: LatLng | undefined;
  /** The stone is laid: the chosen one stands. */
  done: boolean;
  /** What the card takes; nothing until it has been measured. */
  room: Room | null;
  onPick: (at: number) => void;
  onNames: (names: readonly SiteName[]) => void;
}) {
  const { here, sites, at, old, done, room } = p;
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const marks = useRef<HTMLButtonElement[]>([]);
  const say = useRef(p);
  say.current = p;

  const onReady = useCallback((ready: MapLibreMap) => {
    addWay(ready);
    setMap(ready);
  }, []);

  useEffect(() => {
    if (!map) return;
    const all = sites.map((site, i) => {
      const mark = document.createElement("button");
      mark.type = "button";
      mark.className = "sites-mark";
      const art = document.createElement("img");
      art.src = placeOf("castle") ?? "";
      art.alt = "";
      const words = document.createElement("b");
      words.textContent = far(distanceMeters(say.current.here, site));
      mark.append(art, words);
      mark.addEventListener("click", (event) => {
        event.stopPropagation();
        say.current.onPick(i);
      });
      marks.current[i] = mark;
      return new Marker({ element: mark, anchor: "bottom" }).setLngLat([site.lng, site.lat]).addTo(map);
    });
    if (old) {
      const mark = document.createElement("div");
      mark.className = "sites-old";
      mark.textContent = "тепер тут";
      all.push(new Marker({ element: mark, anchor: "bottom" }).setLngLat([old.lng, old.lat]).addTo(map));
    }
    return () => {
      for (const m of all) m.remove();
      marks.current = [];
    };
  }, [map, sites, old]);

  useEffect(() => {
    if (!map) return;
    for (const [i, mark] of marks.current.entries()) {
      mark.classList.toggle("on", i === at);
      mark.classList.toggle("stands", done && i === at);
      mark.setAttribute("aria-pressed", String(i === at));
    }
    setWay(map, here, sites[at] ?? null);
  }, [map, here, sites, at, done]);

  // All the places at once, beside the card. Where they do not fit into close tiles, those are read first.
  useEffect(() => {
    if (!map || !room) return;
    const all = new LngLatBounds();
    for (const { lat, lng } of [here, ...sites]) all.extend([lng, lat]);
    const padding = { top: 132, bottom: room.bottom + 26, left: 46, right: room.right + 46 };
    const fit = () => map.fitBounds(all, { padding, maxZoom: 16, pitch: map.getPitch(), duration: 1300 });
    const zoom = map.cameraForBounds(all, { padding, maxZoom: 16 })?.zoom ?? CLOSE;
    if (zoom >= CLOSE) {
      fit();
      return;
    }
    map.jumpTo({ center: all.getCenter(), zoom: CLOSE + 0.05 });
    map.once("idle", fit);
    const slow = setTimeout(fit, 2_500);
    return () => {
      map.off("idle", fit);
      clearTimeout(slow);
    };
  }, [map, here, sites, room]);

  // The names come with the streets. One that was read from a close tile stays.
  useEffect(() => {
    if (!map) return;
    const names: SiteName[] = sites.map(() => ({ street: null, near: null }));
    const read = () => {
      const close = map.getZoom() >= CLOSE;
      let news = false;
      for (const [i, site] of sites.entries()) {
        const [was, now] = [names[i], nameOf(map, site)];
        if (!was || (was.street && !close)) continue;
        if ((now.street ?? was.street) === was.street && (now.near ?? was.near) === was.near) continue;
        names[i] = { street: now.street ?? was.street, near: now.near ?? was.near };
        news = true;
      }
      if (news) say.current.onNames([...names]);
    };
    read();
    map.on("idle", read);
    return () => {
      map.off("idle", read);
    };
  }, [map, sites]);

  return (
    <div className="sites-map gh" style={{ "--gh-low": `${room?.bottom ?? 0}px` } as React.CSSProperties}>
      <GameMap
        center={here}
        zoom={15.4}
        pitch={48}
        height="100%"
        player={here}
        face={p.face}
        onReady={onReady}
        fleeting
      />
    </div>
  );
}
