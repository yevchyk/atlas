import type { LatLng, LocationAccepted, NearbyResponse, PublicCastleView } from "@atlas/shared";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api } from "../api";
import type { Player } from "../auth/session";
import { useWild } from "../battle3d/online/useWild";
import { FirstCard } from "../battle3d/school/FirstCard";
import { useWallet } from "../economy/wallet";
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
import { GameNav, hrefOf } from "../ui/GameNav";
import { Wallet } from "../ui/Resource";
import { AroundStrip } from "./AroundStrip";
import { around } from "./around";
import { Fronts, useFronts } from "./Fronts";
import { useFace } from "./face";
import { GameMap } from "./GameMap";
import { addMedallions, setMedallions } from "./medallions";
import { addObjectsLayer, setObjects } from "./objects-layer";
import { PlayerMenu } from "./PlayerMenu";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./home.css";

const kyiv: LatLng = { lat: 50.4501, lng: 30.5234 };

/** The game itself: the city on the whole screen, what is around under the thumb. */
export function HomeMap({ player, onLeave }: { player: Player; onLeave: () => void }) {
  const [position, setPosition] = useState<PlayerPosition | null>(getPosition());
  const [status, setStatus] = useState<GpsStatus>(getGpsStatus());
  const [mode, setModeState] = useState<PositionMode>(getMode());
  const lastReport = useRef<ReportedFix | null>(null);
  const [nearby, setNearby] = useState<NearbyResponse | null>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [reports, setReports] = useState(0);
  const [refused, setRefused] = useState<string | null>(null);
  const [castles, setCastleList] = useState<PublicCastleView[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const wild = useWild(reports);
  const fronts = useFronts();
  const balances = useWallet();
  const face = useFace();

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

  const list = useMemo(
    () => (position ? around(position, wild.view, nearby?.objects ?? [], castles) : []),
    [position, wild.view, nearby, castles],
  );

  const onReady = useCallback((instance: MapLibreMap) => {
    addObjectsLayer(instance);
    addMedallions(instance, setPicked);
    // The player stands above the cards, not behind them.
    instance.setPadding({ top: 70, bottom: 230, left: 0, right: 0 });
    setMap(instance);
  }, []);

  useEffect(() => {
    if (map && nearby)
      setObjects(
        map,
        nearby.objects.filter((o) => o.kind !== "lair"),
      );
  }, [map, nearby]);

  useEffect(() => {
    if (map) setMedallions(map, list);
  }, [map, list]);

  // Whatever lies at the bottom, the map's own signs stand above it.
  const screen = useRef<HTMLElement>(null);
  const low = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const watch = new ResizeObserver(([box]) =>
      screen.current?.style.setProperty("--gh-low", `${Math.round(box?.contentRect.height ?? 0)}px`),
    );
    if (low.current) watch.observe(low.current);
    return () => watch.disconnect();
  }, []);

  const lost = mode !== "simulator" && !position && status.kind !== "active";
  return (
    <main className="fb gh" ref={screen}>
      <GameMap
        center={position ?? kyiv}
        player={position}
        face={face}
        follow
        height="100%"
        zoom={16.2}
        pitch={52}
        onReady={onReady}
      />
      <header className="gh-top">
        <PlayerMenu player={player} face={face} onLeave={onLeave} />
        <Wallet balances={balances} />
      </header>
      <Fronts battles={fronts} />
      <div className="gh-bottom" ref={low}>
        {refused && (
          <p className="gh-say" role="alert">
            {refused} Якщо GPS «стрибнув», зачекай, наступна точка пройде.
          </p>
        )}
        {wild.said && (
          <button type="button" className="gh-say" onClick={wild.forget}>
            <span role="status">{wild.said.text}</span>
          </button>
        )}
        {!lost && (
          <FirstCard
            home
            onStart={() => {
              window.location.hash = "#/battles/first";
            }}
          />
        )}
        {lost ? (
          <LocationNotice status={status} onRetry={restartGps} />
        ) : (
          <AroundStrip
            list={list}
            picked={picked}
            busy={wild.busy}
            restUntil={wild.restUntil}
            asked={reports > 0}
            onCall={(band) => void wild.call(band)}
            onPick={(item) => {
              setPicked(item.key);
              map?.easeTo({ center: [item.at.lng, item.at.lat], duration: 600 });
            }}
          />
        )}
        <GameNav
          at="map"
          admin={player.role === "admin"}
          badges={{ battles: fronts.length }}
          onGo={(place) => {
            window.location.hash = hrefOf[place];
          }}
        />
      </div>
    </main>
  );
}
