import "maplibre-gl/dist/maplibre-gl.css";
import { distanceMeters, type LatLng } from "@atlas/shared";
import { Map as MapLibreMap, Marker, NavigationControl, type StyleSpecification, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";
import styleJson from "../../../../assets/map/style.json";
import { loadSprites } from "./objects-layer";
import { addPaintedWorld, loadTexturesOnDemand } from "./painted-world";
import { createTraveller, type Traveller } from "./traveller";

/**
 * The map style lives in assets/map/style.json (Codex's territory): swapping that file
 * changes the look without touching code.
 */
const mapStyle = styleJson as unknown as StyleSpecification;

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
  /**
   * Keep the camera on the player as they move. Dragging the map pauses following;
   * the «До мене» button resumes it.
   */
  follow?: boolean;
}

export function GameMap({ center, zoom = 15, onReady, height = 480, player, follow = false }: GameMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const traveller = useRef<Traveller | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [following, setFollowing] = useState(follow);
  const { lat: centerLat, lng: centerLng } = center;

  // Create the map once; later center changes are handled by the effect below.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the map must be created exactly once
  useEffect(() => {
    if (!container.current) return;
    try {
      const instance = new MapLibreMap({
        container: container.current,
        style: mapStyle,
        center: [center.lng, center.lat],
        zoom,
        // Stamps and sprites are painted from one fixed angle: no tilt, no rotation.
        pitch: 0,
        maxPitch: 0,
        dragRotate: false,
        pitchWithRotate: false,
        attributionControl: { compact: false, customAttribution: osmAttribution },
      });
      instance.addControl(new NavigationControl({ showCompass: false }), "top-right");
      instance.touchZoomRotate.disableRotation();
      loadTexturesOnDemand(instance);
      instance.on("load", async () => {
        const source = Object.keys(instance.getStyle().sources)[0] ?? "openmaptiles";
        await Promise.all([addPaintedWorld(instance, source), loadSprites(instance)]).catch((error: Error) =>
          console.warn("painted map art failed to load", error),
        );
        onReady?.(instance);
        setReady(true);
      });
      // Only drags by the player pause following; programmatic camera moves have no originalEvent.
      instance.on("dragstart", (event) => {
        if (event.originalEvent) setFollowing(false);
      });
      map.current = instance;
    } catch (error) {
      setFailed((error as Error).message);
    }
    return () => {
      traveller.current?.remove();
      traveller.current = null;
      marker.current?.remove();
      marker.current = null;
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
    if (!instance || !ready) return;
    if (!player) {
      traveller.current?.remove();
      traveller.current = null;
      marker.current?.remove();
      marker.current = null;
      return;
    }
    if (!marker.current || !traveller.current) {
      traveller.current = createTraveller(instance);
      marker.current = new Marker({ element: traveller.current.element, anchor: "bottom" })
        .setLngLat([player.lng, player.lat])
        .addTo(instance);
    } else {
      marker.current.setLngLat([player.lng, player.lat]);
    }
    traveller.current.moveTo(player);
  }, [player, ready]);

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
      {follow && !following && player && (
        <button type="button" className="map-recenter" onClick={() => setFollowing(true)}>
          До мене
        </button>
      )}
    </div>
  );
}
