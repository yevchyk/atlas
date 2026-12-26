import type { LatLng, NearbyResponse, PublicCastleView, ResourceId } from "@atlas/shared";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api } from "../api";
import type { Player } from "../auth/session";
import { Icon } from "../battle3d/icons";
import { circleSkill } from "../battle3d/learned";
import { useWild } from "../battle3d/online/useWild";
import { wish } from "../battle3d/online/wish";
import { portraitOf } from "../battle3d/portraits";
import { learned } from "../battle3d/school/learned";
import { resources, useWallet } from "../economy/wallet";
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
import { sound } from "../sound/player";
import { placeOf as paintingOf, signOf } from "../ui/art";
import { GameNav, hrefOf } from "../ui/GameNav";
import { tell } from "../ui/news";
import { Price, ResourceIcon } from "../ui/Resource";
import { usePageStill } from "../ui/still";
import { Wallet } from "../ui/Wallet";
import { type Around, around, cardsOf, goalOf, signsOf, sourceOf } from "./around";
import { Diary } from "./Diary";
import { Encounters, toChoice } from "./Encounters";
import { Fronts, useFronts } from "./Fronts";
import { useFace } from "./face";
import { Gains } from "./Gains";
import { GameMap } from "./GameMap";
import { GuardSign } from "./GuardSign";
import { guardRules, guardsAreKnown, guardsAreNew, type Lost, tallyOf } from "./guards";
import { Homeward } from "./Homeward";
import { HordeSign, useTonight, worried } from "./Horde";
import { Joined } from "./Joined";
import { KeepOffer } from "./KeepOffer";
import { LevelUp } from "./LevelUp";
import { type Landmark, placeOf, type Stamp } from "./landmarks";
import { Morning, useMorning } from "./Morning";
import { addMedallions, setMedallions, setWay } from "./medallions";
import { NewStamp } from "./NewStamp";
import { newDay } from "./newDay";
import { Plate } from "./Plate";
import { SealSign } from "./SealSign";
import { Settings } from "./Settings";
import { SightPlate } from "./SightPlate";
import { Spot } from "./Spot";
import { StepList, Steps, useSteps } from "./Steps";
import { useTurned } from "./Toward";
import { Treasure } from "./Treasure";
import { useGlance } from "./useGlance";
import { type Pressed, useLandmarks } from "./useLandmarks";
import { useLooking } from "./useLooking";
import { useSpots } from "./useSpots";
import { useStride } from "./useStride";
import { useWaters } from "./useWaters";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./home.css";

/** So long a line about what has just happened stays over the map. */
const READ_MS = 7_000;
const kyiv: LatLng = { lat: 50.4501, lng: 30.5234 };
/** What the plates over and under the map take of the screen: the player stands in the middle of the rest. */
const margins = () => (innerHeight < 520 ? { top: 56, bottom: 100 } : { top: 112, bottom: 190 });

/** The way into the first battle: Yarema waits on the player's own street. A captain of others is lent his cossacks. */
const firstBattle = (lent: boolean) => (
  <Plate
    art={<img src={portraitOf("kharakternyk") ?? ""} alt="" />}
    title="Перший бій"
    sub={lent ? "Ярема дає своїх козаків" : "Три хвилини на твоїй вулиці"}
  >
    <a className="fb-main" href="#/battles/first">
      Почати
    </a>
  </Plate>
);

/** The game itself: the city on the whole screen, what is around under the thumb. */
export function HomeMap({
  player,
  onLeave,
  onPlayer,
}: {
  player: Player;
  onLeave: () => void;
  /** The player has got an email. */
  onPlayer: (player: Player) => void;
}) {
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
  const walks = useStride(position);
  const glance = useGlance(map, position, walks);
  const steps = useSteps(
    `${reports} ${wild.said?.text} ${wild.joined?.troop} ${spots.news?.text} ${spots.opened.size}`,
  );
  const [sheet, setSheet] = useState<string | null>(null);
  const fronts = useFronts();
  const morning = useMorning();
  const balances = useWallet();
  const face = useFace();
  const [page, setPage] = useState<"diary" | "settings" | null>(null);
  const [fought] = useState(learned.get);
  // The city opens after the first battle: before it there is one thing to do.
  const ready = steps.view !== null && (steps.view.progress.level > 1 || steps.view.steps.some((s) => s.claimed));
  // Somebody who has grown elsewhere needs no lesson on a new phone.
  const beginner = !fought && steps.view?.progress.level === 1;
  /** A seal the player wants to look at closer. */
  const [seal, setSeal] = useState<{ place: Landmark; stamps: readonly Stamp[]; day?: string } | null>(null);
  /** Seals that came since the diary was open. */
  const [unread, setUnread] = useState(0);
  const onStamp = useCallback(({ place, stamps, touched, left }: Pressed) => {
    sound.play("order", { rate: 0.8, volume: 0.6 });
    sound.shake(40);
    if (touched) {
      setSeal({ place, stamps });
      return;
    }
    setUnread((n) => n + 1);
    tell({
      id: `stamp.${place.id}`,
      sign: <SealSign kind={place.kind} size={42} />,
      say: place.name,
      about: left > 0 ? `Нова печатка. Поруч сяє ще ${left}: торкни` : "Нова печатка в щоденнику",
      open: () => setSeal({ place, stamps }),
    });
  }, []);
  const showSight = useRef<(place: Landmark) => void>(() => undefined);
  /** A neighbour has been where the player had put a guard. */
  const onLost = useCallback((lost: readonly Lost[]) => {
    for (const { place, guard } of lost.slice(0, 2))
      tell({
        id: `guard.${place.id}`,
        sign: guard ? <GuardSign nation={guard.nation} size={34} /> : <SealSign kind={place.kind} own size={42} />,
        say: place.name,
        about: guard ? `${guardRules.names[guard.nation]} замість твоєї. Глянь` : "Твоєї варти тут уже немає",
        open: () => showSight.current(place),
      });
  }, []);
  const sights = useLandmarks(map, position, ready, onStamp, face.nation, reports, onLost);
  const housed = steps.view?.steps.some((s) => s.id === "castle" && s.done) ?? false;
  const tonight = useTonight(housed);
  const onKept = (kept: Player) => {
    setPage(null);
    onPlayer(kept);
    tell({
      sign: <Icon name="tick" size={30} />,
      say: "Гру збережено",
      about: "Ця пошта й пароль відчинять її на будь-якому телефоні.",
    });
  };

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

  const waters = useWaters(map);
  const list = useMemo(
    () =>
      position
        ? around(
            position,
            wild.view,
            nearby?.objects ?? [],
            castles,
            { outposts: spots.outposts, site: spots.site, opened: spots.opened, emptied: spots.emptied },
            waters,
          )
        : [],
    [position, wild.view, nearby, castles, spots.outposts, spots.site, spots.opened, spots.emptied, waters],
  );
  const poured = useMemo(() => new Set([...spots.emptied].map((id) => `place:${id}`)), [spots.emptied]);
  // A full bag: no mill has anything for the player until tomorrow, and the server knows it best.
  useEffect(() => {
    if (spots.full) setAgain((n) => n + 1);
  }, [spots.full]);

  const home = useMemo(() => list.find((a) => a.kind === "castle" && a.mine) ?? null, [list]);
  const { setGoal } = sights;
  showSight.current = setGoal;
  // The first pennants somebody sees are explained once, after their first seal.
  const { at: guards, heard } = sights.guards;
  useEffect(() => {
    if (!heard || sights.stamps.length === 0 || !guardsAreNew()) return;
    const held = tallyOf(sights.list, guards, getPosition()).filter((h) => h.nation !== null);
    const other = held.find((h) => h.nation !== face.nation) ?? held[0];
    const guard = other && guards.get(other.nearest.id);
    if (!guard) return;
    guardsAreKnown();
    tell({
      id: "guards",
      sign: <GuardSign nation={guard.nation} size={34} />,
      say: "Чиє це місто?",
      about: "Вимпел каже, чия варта біля печатки. Торкни",
      open: () => showSight.current(other.nearest),
    });
  }, [sights.list, sights.stamps, guards, heard, face.nation]);
  // Whoever comes back from a battle for a sight sees who stands there now.
  useEffect(() => {
    const place = ready && wish.sight && sights.list.find((l) => l.id === wish.sight);
    if (!place) return;
    wish.sight = null;
    setGoal(place);
  }, [ready, sights.list, setGoal]);
  const look = useRef<(key: string) => void>(() => undefined);
  look.current = (key) => {
    setPicked(key);
    setSheet(null);
    setGoal(null);
    const item = list.find((a) => a.key === key);
    if (item && position) glance(position, item.at, "unseen");
  };
  const onReady = useCallback((instance: MapLibreMap) => {
    addMedallions(instance, (key) => look.current(key));
    // Streets come from another server than the game: without them everything else still works.
    instance.on("error", (event) => "sourceId" in event && setStreets(false));
    instance.on("data", (event) => "tile" in event && setStreets(true));
    // The player stands above the plates, not behind them.
    const room = () => instance.setPadding({ ...margins(), left: 0, right: 0 });
    room();
    instance.on("resize", room);
    if (import.meta.env.DEV) Object.assign(window, { atlasMap: instance });
    setMap(instance);
  }, []);

  useEffect(() => {
    if (map) setMedallions(map, signsOf(list, picked), picked);
  }, [map, list, picked]);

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
  useTurned(map, screen);
  useLooking(map, screen);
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
    if (item.open && item.kind !== "site") circleSkill.learn();
    if (item.kind === "chest" && item.spot) act(spots.open(item.spot.id));
    else if (item.kind === "outpost" && item.spot) act(spots.collect(item.spot.id));
    else if (item.kind === "place" && item.open && item.spot) act(spots.take(item.spot.id));
    else setSheet(item.key);
  };
  /** The outpost stands some way off: the map shows where. */
  const settle = async () => {
    const post = await spots.place();
    if (!post) return;
    setSheet(null);
    setPicked(`outpost:${post.id}`);
    if (position) glance(position, post);
  };
  /** The server has told, and there is no side yet. */
  const undecided = face.nation === null && face.among.length > 0;
  const show = (item: Around) => {
    setPicked(item.key);
    if (position) glance(position, item.at);
  };
  /** The way to the closest place that has what is wanted; if there is none around, where such places are. */
  const find = (wanted: readonly ResourceId[]) => {
    const source = sourceOf(wanted, list);
    if (source) return show(source);
    const what = resources.find((r) => r.id === wanted[0]);
    if (what) tell({ id: "find", sign: <ResourceIcon id={what.id} />, say: "Поруч немає", about: what.found });
  };
  const known = nearby !== null && map !== null && position !== null;
  // A house has sent the player here for what it lacks.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as soon as it is known what lies around
  useEffect(() => {
    if (!known || !wish.find) return;
    find(wish.find);
    wish.find = null;
  }, [known]);
  // What stood here yesterday stands elsewhere today: whoever comes back in the morning is not left to wonder.
  useEffect(() => {
    if (!known || !ready || !newDay()) return;
    tell({
      id: "day",
      sign: <img src={paintingOf("chest") ?? ""} alt="" />,
      say: "Новий день",
      about: "Скрині й лігва вже на інших місцях",
    });
  }, [known, ready]);
  const toGoal = (goal: Around) => {
    setPicked(goal.key);
    if (goal.open && goal.href) window.location.hash = goal.href;
    else if (goal.open && goal.band) undecided ? toChoice() : void wild.call(goal.band);
    else if (goal.open && goal.spot) atSpot(goal);
    else show(goal);
  };
  const toSight = (place: Landmark) => {
    setPage(null);
    setSheet(null);
    setPicked(null);
    setGoal(place);
    if (position) glance(position, place.at);
  };
  /** The seal is in the diary, and somebody stands guard at that sight: the next thing to look at. */
  const leaveSeal = () => {
    setSeal(null);
    if (seal && !seal.day && page === null && sights.guards.at.has(seal.place.id)) setGoal(seal.place);
  };
  const toDiary = () => {
    setPage("diary");
    setUnread(0);
  };
  const lost = mode !== "simulator" && !position && status.kind !== "active";
  const lead = [
    ...(morning ? [{ key: "morning", plate: <Morning last={morning} /> }] : []),
    ...(beginner ? [{ key: "first", plate: firstBattle(face.nation !== null && face.nation !== "volnytsia") }] : []),
  ];
  return (
    <main className="fb gh" ref={screen}>
      <GameMap
        center={position ?? kyiv}
        player={position}
        face={face.url}
        onPlayer={toDiary}
        motto={circleSkill.known() || !sights.motto ? null : "Що в колі, те можна взяти"}
        mottoHigh={sights.motto === "high"}
        follow
        height="100%"
        zoom={15.6}
        pitch={52}
        onReady={onReady}
      />
      <header className="gh-top">
        <Wallet balances={balances} onFind={(id) => find([id])} />
        <div className="gh-row">
          <Fronts battles={fronts} />
          {tonight && worried(tonight) && <HordeSign plan={tonight} />}
        </div>
      </header>
      {page === "diary" && (
        <Diary
          name={player.name}
          face={face}
          progress={steps.view?.progress ?? null}
          night={tonight}
          city={{
            stamps: sights.stamps,
            next: sights.next,
            onGo: toSight,
            onSeal: (s) => setSeal({ place: placeOf(s), stamps: sights.stamps, day: s.day }),
            guards: tallyOf(sights.list, sights.guards.at, position),
          }}
          steps={
            steps.view && (
              <StepList view={steps.view} busy={steps.busy} said={steps.said} onClaim={(id) => void steps.claim(id)} />
            )
          }
          onSettings={() => setPage("settings")}
          onClose={() => setPage((now) => (now === "diary" ? null : now))}
        />
      )}
      {page === "settings" && (
        <Settings player={player} onLeave={onLeave} onKept={onKept} onClose={() => setPage(null)} />
      )}
      <KeepOffer player={player} castle={housed} onKept={onKept} />
      {spots.trove ? (
        <Treasure trove={spots.trove} onClose={spots.closeTrove} />
      ) : wild.joined ? (
        <Joined {...wild.joined} onClose={wild.greet} />
      ) : seal ? (
        <NewStamp {...seal} onClose={leaveSeal} />
      ) : null}
      <LevelUp player={player.id} progress={steps.view?.progress ?? null} />
      <Homeward map={map} home={home} onGo={() => home && show(home)} />
      <Gains map={map} here={position} list={list} emptied={poured} onTake={atSpot} />
      <div className="gh-bottom" ref={low}>
        <button type="button" className="gh-book" aria-label="Щоденник мандрівника" onClick={toDiary}>
          <img src={signOf("book") ?? ""} alt="" />
          {unread > 0 && <i className="ui-seal">{unread}</i>}
        </button>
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
        {steps.said && <p className="gh-say">{steps.said}</p>}
        {!streets && <p className="gh-say">Вулиці не вантажаться. Перевір інтернет, решта гри працює.</p>}
        {!lost && !opened && (
          <Steps
            view={steps.view}
            beginner={beginner}
            walks={walks}
            busy={steps.busy}
            onClaim={(id) => void steps.claim(id)}
            goalOf={(step) => goalOf(step, list)}
            onGoal={toGoal}
            onAll={toDiary}
          />
        )}
        {lost ? (
          <LocationNotice status={status} onRetry={restartGps} />
        ) : opened ? (
          <Spot
            key={opened.key}
            item={opened}
            outposts={spots.outposts}
            site={spots.site}
            busy={spots.busy}
            onPlace={() => void settle()}
            onCollect={(id) => act(spots.collect(id))}
            onRemove={(id) => act(spots.remove(id))}
            onOpen={(id) => act(spots.open(id))}
            onTake={(id) => act(spots.take(id))}
            onClose={() => setSheet(null)}
          />
        ) : sights.goal ? (
          <div className="gh-one">
            <SightPlate
              place={sights.goal}
              own={sights.stamps.some((s) => s.id === sights.goal?.id)}
              here={position}
              guards={sights.guards}
              side={face.nation}
              onClose={() => setGoal(null)}
            />
          </div>
        ) : (
          <Encounters
            lead={lead}
            list={cardsOf(list, picked)}
            picked={picked}
            busy={wild.busy || spots.busy}
            restUntil={wild.restUntil}
            restWalk={wild.view?.restWalk ?? 0}
            enough={wild.view?.enough ?? false}
            undecided={undecided}
            asked={reports > 0}
            onLook={(item) => {
              setPicked(item?.key ?? null);
              if (item && position) glance(position, item.at, "unseen");
            }}
            onShow={show}
            onAbout={(item) => {
              setPicked(item.key);
              setSheet(item.key);
            }}
            onSpot={atSpot}
            onCall={(band) => void wild.call(band)}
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
