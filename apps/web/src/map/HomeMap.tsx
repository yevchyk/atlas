import type { LatLng, NearbyResponse, PublicCastleView } from "@atlas/shared";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api } from "../api";
import type { Player } from "../auth/session";
import { useWild } from "../battle3d/online/useWild";
import { FirstCard } from "../battle3d/school/FirstCard";
import { useWallet } from "../economy/wallet";
import { getGpsStatus, restartGps, subscribeGpsStatus } from "../location/gps";
import type { GpsStatus } from "../location/gps-status";
import { LocationNotice } from "../location/LocationNotice";
import { useReports } from "../location/report";
import {
  getMode,
  getPosition,
  type PlayerPosition,
  type PositionMode,
  subscribeMode,
  subscribePosition,
} from "../location/store";
import { signOf } from "../ui/art";
import { GameNav, hrefOf } from "../ui/GameNav";
import { Price, Wallet } from "../ui/Resource";
import { usePageStill } from "../ui/still";
import { AroundStrip } from "./AroundStrip";
import { type Around, around, cardsOf, goalOf } from "./around";
import { Diary } from "./Diary";
import { Fronts, useFronts } from "./Fronts";
import { useFace } from "./face";
import { GameMap } from "./GameMap";
import { Joined } from "./Joined";
import { LevelUp } from "./LevelUp";
import { Morning, useMorning } from "./Morning";
import { addMedallions, setMedallions, setWay, showBoth } from "./medallions";
import { NewStamp } from "./NewStamp";
import { PlayerMenu } from "./PlayerMenu";
import { Spot } from "./Spot";
import { Steps, useSteps } from "./Steps";
import { Treasure } from "./Treasure";
import { useLandmarks } from "./useLandmarks";
import { useSpots } from "./useSpots";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./home.css";

/** So long a line about what has just happened stays over the map. */
const READ_MS = 7_000;
const kyiv: LatLng = { lat: 50.4501, lng: 30.5234 };

/** The game itself: the city on the whole screen, what is around under the thumb. */
export function HomeMap({ player, onLeave }: { player: Player; onLeave: () => void }) {
  usePageStill();
  const [position, setPosition] = useState<PlayerPosition | null>(getPosition());
  const [status, setStatus] = useState<GpsStatus>(getGpsStatus());
  const [mode, setModeState] = useState<PositionMode>(getMode());
  const [nearby, setNearby] = useState<NearbyResponse | null>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const { count: told, refused } = useReports();
  const [again, setAgain] = useState(0);
  /** Grows with every reason to ask what is around: an accepted report, or the end of a window. */
  const reports = told === 0 ? 0 : told + again;
  const [streets, setStreets] = useState(true);
  const [castles, setCastleList] = useState<PublicCastleView[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const wild = useWild(reports);
  const spots = useSpots(position, reports);
  const steps = useSteps(
    `${reports} ${wild.said?.text} ${wild.joined?.troop} ${spots.news?.text} ${spots.opened.size}`,
  );
  const [sheet, setSheet] = useState<string | null>(null);
  const fronts = useFronts();
  const morning = useMorning();
  const balances = useWallet();
  const face = useFace();
  const [diary, setDiary] = useState(false);
  // The city opens after the first battle: before it there is one thing to do.
  const ready = steps.view !== null && (steps.view.progress.level > 1 || steps.view.steps.some((s) => s.claimed));
  const sights = useLandmarks(map, position, ready);

  useEffect(() => subscribePosition(setPosition), []);
  useEffect(() => subscribeGpsStatus(setStatus), []);
  useEffect(() => subscribeMode(setModeState), []);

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
    const timer = setTimeout(() => setAgain((n) => n + 1), Math.max(1_000, wait));
    return () => clearTimeout(timer);
  }, [nearby]);

  const list = useMemo(
    () =>
      position
        ? around(position, wild.view, nearby?.objects ?? [], castles, {
            outposts: spots.outposts,
            site: spots.site,
            opened: spots.opened,
          })
        : [],
    [position, wild.view, nearby, castles, spots.outposts, spots.site, spots.opened],
  );

  const onReady = useCallback((instance: MapLibreMap) => {
    addMedallions(instance, (key) => {
      setPicked(key);
      setSheet(/^(place|chest|outpost):/.test(key) ? key : null);
    });
    // Streets come from another server than the game: without them everything else still works.
    instance.on("error", (event) => "sourceId" in event && setStreets(false));
    instance.on("data", (event) => "tile" in event && setStreets(true));
    // The player stands above the cards, not behind them.
    instance.setPadding({ top: 70, bottom: 230, left: 0, right: 0 });
    if (import.meta.env.DEV) Object.assign(window, { atlasMap: instance });
    setMap(instance);
  }, []);

  useEffect(() => {
    if (map)
      setMedallions(
        map,
        list.filter((a) => a.kind !== "site"),
      );
  }, [map, list]);

  // The way to what is chosen, straight as the crow flies: streets are the walker's own business.
  const aim = sights.goal ?? list.find((a) => a.key === picked && !a.open);
  useEffect(() => {
    if (map) setWay(map, position, aim?.at ?? null);
  }, [map, position, aim]);

  // Good news has been read after a few seconds; it does not wait for a tap.
  const { said, forget: forgetSaid } = wild;
  const { news, forget: forgetNews } = spots;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the words are the reason, the ways to forget them never change
  useEffect(() => {
    if (!said && !news) return;
    const timer = setTimeout(() => {
      forgetSaid();
      forgetNews();
    }, READ_MS);
    return () => clearTimeout(timer);
  }, [said, news]);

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

  const opened = sheet === null ? undefined : list.find((a) => a.key === sheet);
  const act = (work: Promise<boolean>) => void work.then((ok) => ok && setSheet(null));
  const atSpot = (item: Around) => {
    if (item.kind === "chest" && item.spot) act(spots.open(item.spot.id));
    else if (item.kind === "outpost" && item.spot) act(spots.collect(item.spot.id));
    else setSheet(item.key);
  };
  const toGoal = (goal: Around) => {
    setPicked(goal.key);
    if (goal.open && goal.href) window.location.hash = goal.href;
    else if (goal.open && goal.band) void wild.call(goal.band);
    else if (goal.open && goal.spot) atSpot(goal);
    else if (map && position) showBoth(map, position, goal.at);
  };
  const lost = mode !== "simulator" && !position && status.kind !== "active";
  return (
    <main className="fb gh" ref={screen}>
      <GameMap
        center={position ?? kyiv}
        player={position}
        face={face.url}
        follow
        height="100%"
        zoom={15.6}
        pitch={52}
        onReady={onReady}
      />
      <header className="gh-top">
        <PlayerMenu
          player={player}
          face={face}
          progress={steps.view?.progress ?? null}
          onDiary={() => setDiary(true)}
          onLeave={onLeave}
        />
        <Wallet balances={balances} />
        <button type="button" className="gh-book" aria-label="Щоденник мандрівника" onClick={() => setDiary(true)}>
          <img src={signOf("book") ?? ""} alt="" />
        </button>
      </header>
      {diary && (
        <Diary
          city={{
            stamps: sights.stamps,
            next: sights.next,
            onGo: (place) => {
              setDiary(false);
              sights.setGoal(place);
              if (map && position) showBoth(map, position, place.at);
            },
          }}
          onClose={() => setDiary(false)}
        />
      )}
      <Fronts battles={fronts} />
      {spots.trove ? (
        <Treasure trove={spots.trove} onClose={spots.closeTrove} />
      ) : wild.joined ? (
        <Joined {...wild.joined} onClose={wild.greet} />
      ) : sights.fresh ? (
        <NewStamp key={sights.fresh.id} place={sights.fresh} stamps={sights.stamps} onClose={sights.close} />
      ) : (
        <LevelUp player={player.id} progress={steps.view?.progress ?? null} />
      )}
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
        {spots.news && (
          <button type="button" className="gh-say" onClick={spots.forget}>
            <span role="status">
              {spots.news.text} {spots.news.gain && <Price of={spots.news.gain} />}
            </span>
          </button>
        )}
        {!streets && <p className="gh-say">Вулиці не вантажаться. Перевір інтернет, решта гри працює.</p>}
        {!opened && morning && <Morning last={morning} />}
        {!lost && !opened && !morning && (
          <FirstCard
            home
            onStart={() => {
              window.location.hash = "#/battles/first";
            }}
          />
        )}
        {!lost && !opened && !morning && (
          <Steps
            view={steps.view}
            busy={steps.busy}
            said={steps.said}
            onClaim={(id) => void steps.claim(id)}
            goalOf={(step) => goalOf(step, list)}
            onGoal={toGoal}
          />
        )}
        {opened && position && (
          <Spot
            key={opened.key}
            item={opened}
            position={position}
            outposts={spots.outposts}
            site={spots.site}
            busy={spots.busy}
            onPlace={() => act(spots.place())}
            onCollect={(id) => act(spots.collect(id))}
            onRemove={(id) => act(spots.remove(id))}
            onOpen={(id) => act(spots.open(id))}
            onClose={() => setSheet(null)}
          />
        )}
        {lost ? (
          <LocationNotice status={status} onRetry={restartGps} />
        ) : (
          <AroundStrip
            list={cardsOf(list, steps.view?.progress.level ?? 1, picked)}
            picked={picked}
            busy={wild.busy || spots.busy}
            restUntil={wild.restUntil}
            enough={wild.view?.enough ?? false}
            asked={reports > 0}
            onSpot={atSpot}
            onCall={(band) => void wild.call(band)}
            onPick={(item) => {
              setPicked(item.key);
              setSheet(item.spot ? item.key : null);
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
