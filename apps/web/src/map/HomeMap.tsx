import type { LatLng, LocationAccepted } from "@atlas/shared";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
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
import { GameMap } from "./GameMap";

const kyiv: LatLng = { lat: 50.4501, lng: 30.5234 };

/** The main game map: follows the player, explains missing location access, reports position to the server. */
export function HomeMap() {
  const [position, setPosition] = useState<PlayerPosition | null>(getPosition());
  const [status, setStatus] = useState<GpsStatus>(getGpsStatus());
  const [mode, setModeState] = useState<PositionMode>(getMode());
  const lastReport = useRef<ReportedFix | null>(null);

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
    }).catch((error: unknown) => {
      // Not fatal for the map; the next fix retries.
      lastReport.current = null;
      console.warn("location report failed", error);
    });
  }, [position]);

  return (
    <div>
      {mode === "simulator" ? (
        <p className="notice" role="status">
          Позицію задає симулятор локації (режим розробки).
        </p>
      ) : (
        <LocationNotice status={status} onRetry={restartGps} />
      )}
      <GameMap center={position ?? kyiv} player={position} follow height="70vh" />
    </div>
  );
}
