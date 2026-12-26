import "maplibre-gl/dist/maplibre-gl.css";
import { distanceMeters, type LatLng } from "@atlas/shared";
import { Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";
import { dressed } from "./dress";
import { imagesOnDemand } from "./images";
import { REACH } from "./reach";
import { cover, recall, remember } from "./sight";

// MapLibre 6 guesses its worker URL from its own module URL, which breaks once Vite bundles it.
// Point it at the worker file that Vite copies into the build.
setWorkerUrl(workerUrl);

/** Shown even before tiles load or if a replacement style forgets it: OSM data requires it. */
const osmAttribution =
  '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap contributors</a>';

export interface GameMapProps {
  center: LatLng;
  zoom?: number;
  /** Called once the map is ready, for layers and markers added by other modules. */
  onReady?: (map: MapLibreMap) => void;
  height?: number | string;
  /** Where to draw the player's marker; omit to draw none. */
  player?: LatLng | null;
  /** The player's portrait in the marker. */
  face?: string | null;
  /** How far the player reaches, metres: the light on the ground is so wide. */
  reach?: number;
  /** Words along the edge of that light. */
  motto?: string | null;
  /** They lie along the upper half of it: the lower one is taken. */
  mottoHigh?: boolean;
  /** A touch on the player. */
  onPlayer?: () => void;
  /**
   * Keep the camera on the player as they move. Dragging the map pauses following;
   * the «До мене» button resumes it.
   */
  follow?: boolean;
  /** Degrees the eye leans to the horizon; the city stands up when it is above zero. */
  pitch?: number;
  /** Looked at once and left: the map of the game does not begin where this one has ended. */
  fleeting?: boolean;
}

const EQUATOR = 40_075_016.686;
/** How much ground one pixel of the map shows: its tiles are 512 pixels wide. */
const metresPerPixel = (lat: number, zoom: number) => (EQUATOR * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);

/** Words along the lower half of the circle or the upper one, inside of its edge. */
const round = (words: string, high: boolean): string => `<svg viewBox="0 0 300 300" aria-hidden="true">
  <path id="gh-round" d="${high ? "M28 150a122 122 0 0 1 244 0" : "M12 150a138 138 0 0 0 276 0"}" fill="none"/>
  <text text-anchor="middle"><textPath href="#gh-round" startOffset="50%">${words}</textPath></text>
</svg>`;

export function GameMap(p: GameMapProps) {
  const { center, zoom = 15, onReady, height = 480, player, face = null, follow = false, pitch = 0 } = p;
  const { reach = REACH, motto = null, mottoHigh = false } = p;
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const marker = useRef<Marker | null>(null);
  /** The light on the ground under the player, lying as the ground does. */
  const ground = useRef<Marker | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [following, setFollowing] = useState(follow);
  /** Whether the streets have come: until then things would float over an empty field. */
  const [laid, setLaid] = useState(false);
  const { lat: centerLat, lng: centerLng } = center;
  const touched = useRef(p.onPlayer);
  touched.current = p.onPlayer;

  // Create the map once; later center changes are handled by the effect below.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the map must be created exactly once
  useEffect(() => {
    if (!container.current) return;
    try {
      const before = p.fleeting ? null : recall(center, pitch);
      const instance = new MapLibreMap({
        container: container.current,
        style: dressed(),
        pitch: before?.pitch ?? pitch,
        bearing: before?.bearing ?? 0,
        maxPitch: 60,
        canvasContextAttributes: { antialias: true },
        center: [center.lng, center.lat],
        zoom: before?.zoom ?? zoom,
        attributionControl: { compact: false, customAttribution: osmAttribution },
      });
      if (before) {
        cover(instance, before);
        setLaid(true);
      }
      imagesOnDemand(instance);
      instance.addControl(new NavigationControl({ showCompass: false }), "top-right");
      // Not "load": that one waits for the tiles, and without them the game around the player would never appear.
      instance.once("style.load", () => onReady?.(instance));
      instance.on("load", () => {
        if (pitch > 0) {
          // The first street names and marks stay above the roofs.
          void import("./city/layer").then(
            ({ addCity }) => map.current === instance && addCity(instance, "road-label"),
          );
        }
      });
      // The game's own marks are sources too: only the streets count.
      instance.on("sourcedata", (event) => {
        if (event.sourceId === "openmaptiles" && event.tile && event.isSourceLoaded) setLaid(true);
      });
      // Without streets the game goes on, and says so elsewhere.
      instance.on("error", (event) => "sourceId" in event && setLaid(true));
      // Only drags by the player pause following; programmatic camera moves have no originalEvent.
      instance.on("dragstart", (event) => {
        if (event.originalEvent) setFollowing(false);
      });
      map.current = instance;
    } catch (error) {
      setFailed((error as Error).message);
    }
    return () => {
      for (const m of [marker, ground]) {
        m.current?.remove();
        m.current = null;
      }
      if (map.current && !p.fleeting) remember(map.current);
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = map.current;
    if (!instance || (follow && !following)) return;
    const current = instance.getCenter();
    // Glide for walking-sized moves; jump when the first fix lands far from the default view.
    const far = distanceMeters({ lat: current.lat, lng: current.lng }, { lat: centerLat, lng: centerLng }) > 5_000;
    if (far) instance.jumpTo({ center: [centerLng, centerLat] });
    else instance.easeTo({ center: [centerLng, centerLat], duration: 500 });
  }, [centerLat, centerLng, follow, following]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    if (!player) {
      marker.current?.remove();
      ground.current?.remove();
      marker.current = null;
      return;
    }
    if (!marker.current) {
      const light = document.createElement("div");
      light.className = "player-ground";
      // It lies on the ground, and its words are always at the feet of the reader.
      ground.current = new Marker({ element: light, pitchAlignment: "map", rotationAlignment: "viewport" })
        .setLngLat([player.lng, player.lat])
        .addTo(instance);
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "player-marker";
      dot.title = "Ти тут";
      dot.addEventListener("click", (event) => {
        event.stopPropagation();
        touched.current?.();
      });
      marker.current = new Marker({ element: dot, anchor: "bottom" })
        .setLngLat([player.lng, player.lat])
        .addTo(instance);
    } else {
      marker.current.setLngLat([player.lng, player.lat]);
      ground.current?.setLngLat([player.lng, player.lat]);
    }
    const dot = marker.current.getElement();
    dot.classList.toggle("faced", face !== null);
    dot.style.setProperty("--face", face ? `url("${face}")` : "none");
  }, [player, face]);

  // As wide on the ground as the player reaches, at any height of the eye.
  const here = player !== null && player !== undefined;
  useEffect(() => {
    const instance = map.current;
    if (!instance || !here) return;
    const size = () => {
      const across = (2 * reach) / metresPerPixel(instance.getCenter().lat, instance.getZoom());
      ground.current?.getElement().style.setProperty("--reach", `${Math.round(across)}px`);
    };
    size();
    instance.on("zoom", size);
    return () => {
      instance.off("zoom", size);
    };
  }, [here, reach]);

  useEffect(() => {
    const light = ground.current?.getElement();
    if (!light || !here) return;
    light.innerHTML = motto ? round(motto, mottoHigh) : "";
  }, [here, motto, mottoHigh]);

  if (failed) {
    return (
      <p className="error">
        Карта не запустилась: {failed}. Потрібен браузер із підтримкою WebGL. Дані карти © OpenStreetMap contributors.
      </p>
    );
  }

  return (
    <div className="game-map-wrap">
      <div ref={container} className="game-map" style={{ height }} />
      <p className="map-mist" data-laid={laid || undefined}>
        Розгортаємо мапу міста…
      </p>
      {follow && !following && player && (
        <button type="button" className="map-recenter" onClick={() => setFollowing(true)}>
          До мене
        </button>
      )}
    </div>
  );
}
