import type { LatLng, LocationAccepted, NearbyResponse, PublicCastleView, WildView } from "@atlas/shared";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "../api";
import { WildNearby } from "../battle3d/online/WildNearby";
import { getGpsStatus, restartGps, startGps, subscribeGpsStatus } from "../location/gps";
import { type GpsStatus, type ReportedFix, shouldReport } from "../location/gps-status";
import { LocationNotice } from "../location/LocationNotice";
import {
  getMode,
  getPosition,
  type PlayerPosition,
  type PositionMode,
  subscribeMode,
  subscribePosition,
} from "../location/store";
import { CastlesNearby } from "./CastlesNearby";
import { addCastlesLayer, setCastles } from "./castles-layer";
import { GameMap } from "./GameMap";
import { LairsNearby } from "./LairsNearby";
import { addObjectsLayer, objectName, setObjects } from "./objects-layer";
import { addWildLayer, setWild } from "./wild-layer";

const kyiv: LatLng = { lat: 50.4501, lng: 30.5234 };

/** The main game map: follows the player, explains missing location access, reports position to the server. */
export function HomeMap() {
  const [position, setPosition] = useState<PlayerPosition | null>(getPosition());
  const [status, setStatus] = useState<GpsStatus>(getGpsStatus());
  const [mode, setModeState] = useState<PositionMode>(getMode());
  const lastReport = useRef<ReportedFix | null>(null);
  const [nearby, setNearby] = useState<NearbyResponse | null>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [reports, setReports] = useState(0);
  const [refused, setRefused] = useState<string | null>(null);
  const [castles, setCastleList] = useState<PublicCastleView[]>([]);
  const [wild, setWildView] = useState<WildView | null>(null);

  useEffect(() => subscribePosition(setPosition), []);
  useEffect(() => subscribeGpsStatus(setStatus), []);
  useEffect(() => subscribeMode(setModeState), []);
  useEffect(() => startGps(), []);

  useEffect(() => {
    if (!position) return;
    const fix = { lat: position.lat, lng: position.lng, at: Date.now() };
    if (!shouldReport(lastReport.current, fix)) return;
    lastReport.current = fix;
    api<LocationAccepted>("/location", {
      method: "POST",
      body: { lat: position.lat, lng: position.lng, accuracy: position.accuracy, source: position.source },
    })
      .then(() => {
        setRefused(null);
        setReports((n) => n + 1);
      })
      .catch((error: unknown) => {
        // Not fatal for the map; the next fix retries.
        lastReport.current = null;
        if (error instanceof ApiError && error.code === "impossible_movement") setRefused(error.message);
        else console.warn("location report failed", error);
      });
  }, [position]);

  // What is around: asked after every accepted report (the server keeps the set for the window).
  // biome-ignore lint/correctness/useExhaustiveDependencies: refetch on accepted reports, not on every fix
  useEffect(() => {
    if (reports === 0 || !position) return;
    api<NearbyResponse>(`/world/nearby?lat=${position.lat}&lng=${position.lng}`)
      .then(setNearby)
      .catch((error: unknown) => {
        if (!(error instanceof ApiError && error.status === 409)) console.warn("nearby failed", error);
      });
  }, [reports]);

  // Castles around, at their public points; asked with the nearby set.
  // biome-ignore lint/correctness/useExhaustiveDependencies: refetch on accepted reports, not on every fix
  useEffect(() => {
    if (reports === 0 || !position) return;
    api<{ castles: PublicCastleView[] }>(`/castles?lat=${position.lat}&lng=${position.lng}&radius=3000`)
      .then((result) => setCastleList(result.castles))
      .catch((error: unknown) => console.warn("castles failed", error));
  }, [reports]);

  // Ask again when the set expires, even if the player stands still.
  useEffect(() => {
    if (!nearby) return;
    const wait = new Date(nearby.refreshesAt).getTime() - Date.now() + 1_000;
    const timer = setTimeout(() => setReports((n) => n + 1), Math.max(1_000, wait));
    return () => clearTimeout(timer);
  }, [nearby]);

  const onReady = useCallback((instance: MapLibreMap) => {
    addObjectsLayer(instance);
    addCastlesLayer(instance);
    addWildLayer(instance);
    setMap(instance);
  }, []);

  useEffect(() => {
    if (map && nearby) setObjects(map, nearby.objects);
  }, [map, nearby]);

  useEffect(() => {
    if (map) setCastles(map, castles);
  }, [map, castles]);

  useEffect(() => {
    if (map && wild) setWild(map, wild);
  }, [map, wild]);

  return (
    <div>
      {mode === "simulator" ? (
        <p className="notice" role="status">
          Позицію задає симулятор локації (режим розробки).
        </p>
      ) : (
        <LocationNotice status={status} onRetry={restartGps} />
      )}
      {refused && (
        <p className="notice" role="alert">
          Сервер не прийняв позицію: {refused} Якщо GPS «стрибнув», зачекай — наступна точка пройде.
        </p>
      )}
      <GameMap center={position ?? kyiv} player={position} follow height="70vh" onReady={onReady} />
      {reports > 0 && <WildNearby moved={reports} onSeen={setWildView} />}
      {nearby && position && <LairsNearby objects={nearby.objects} position={position} />}
      <CastlesNearby castles={castles} />
      {nearby && (
        <details className="nearby-list">
          <summary>
            Поруч: {nearby.objects.length} · набір оновиться о{" "}
            {new Date(nearby.refreshesAt).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" })}
          </summary>
          <ol>
            {nearby.objects.map((o) => (
              <li key={o.id}>
                {objectName(o.kind)}, рівень {o.level} —{" "}
                {o.distance < 1000 ? `${o.distance} м` : `${(o.distance / 1000).toFixed(1)} км`}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
