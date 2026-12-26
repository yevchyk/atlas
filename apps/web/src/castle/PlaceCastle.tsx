import type { SiteGround } from "@atlas/battle/field";
import type { ArmyView, CastleSitesView, LatLng, PlayerNation } from "@atlas/shared";
import { distanceMeters } from "@atlas/shared";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import rules from "../../../../content/castle/rules.json";
import { ApiError, api } from "../api";
import { besiegedFrom } from "../battle3d/castle/sides";
import { Icon } from "../battle3d/icons";
import { tellWhere } from "../location/report";
import { getPosition, type PlayerPosition, subscribePosition } from "../location/store";
import { useFace } from "../map/face";
import { sound } from "../sound/player";
import { useBack, useEscape } from "../ui/back";
import { troubleText } from "../ui/trouble";
import { far, many } from "../ui/words";
import type { Room, SiteName } from "./SiteMap";
import { shortList } from "./sites";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./household.css";
import "./sites.css";

/** The map brings its engine with it. */
const SiteMap = lazy(() => import("./SiteMap").then((m) => ({ default: m.SiteMap })));

/** The stone falls and the dust settles before the gate opens. */
const STANDS_MS = 1_300;

/** What the builders are busy with while the server takes the ground. */
const labours = ["Міряємо двір…", "Копаємо під мур…", "Тешемо браму…", "Кладемо перший камінь…"];
const LABOUR_MS = 1_100;
function Labour() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN((was) => Math.min(was + 1, labours.length - 1)), LABOUR_MS);
    return () => clearInterval(t);
  }, []);
  return <span role="status">{labours[n]}</span>;
}

/** Places the server has offered, and where the player stood when it did. */
interface Plan {
  from: LatLng;
  sites: LatLng[];
}

/** The way back to the castle that stands. */
function Leave({ onClose }: { onClose: () => void }) {
  useBack(onClose);
  useEscape(onClose);
  return (
    <button type="button" className="sites-close" aria-label="Лишити, де стоїть" onClick={onClose}>
      <Icon name="close" size={17} />
    </button>
  );
}

/**
 * The first stone: the player sees on the streets of their own city where the castle may stand, and chooses. With
 * `moving` it is the castle they have already that goes to the chosen place.
 */
export function PlaceCastle({
  onPlaced,
  moving,
  onClose,
}: {
  onPlaced: () => void;
  moving?: LatLng;
  onClose?: () => void;
}) {
  const [nation, setNation] = useState<PlayerNation | null | undefined>(undefined);
  const [here, setHere] = useState<PlayerPosition | null>(getPosition());
  const [plan, setPlan] = useState<Plan | null>(null);
  const [at, setAt] = useState(0);
  const [names, setNames] = useState<readonly SiteName[]>([]);
  /** From where a castle at each of the places could be besieged, as far as it has been asked. */
  const [grounds, setGrounds] = useState<ReadonlyMap<LatLng, SiteGround["ways"] | "unknown">>(new Map());
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const face = useFace();
  const card = useRef<HTMLElement>(null);
  const [room, setRoom] = useState<Room | null>(null);
  useEffect(() => {
    api<ArmyView>("/army").then(
      (army) => setNation(army.nation),
      (error: unknown) => setSaid(troubleText(error)),
    );
  }, []);
  useEffect(() => subscribePosition(setHere), []);

  const ask = useCallback(async () => {
    const from = getPosition();
    if (!from) return;
    try {
      // The server believes only a fresh word about where the player is.
      await tellWhere();
      const { sites } = await api<CastleSitesView>(`/castle/sites?lat=${from.lat}&lng=${from.lng}`);
      setNames([]);
      setAt(0);
      setPlan({ from: { lat: from.lat, lng: from.lng }, sites: shortList(sites, from) });
    } catch (error) {
      setSaid(troubleText(error));
    }
  }, []);
  const known = here !== null;
  useEffect(() => {
    if (nation && known) void ask();
  }, [nation, known, ask]);

  // The streets around a place are measured when it is looked at; without an answer the choice is still free.
  const looked = plan?.sites[at];
  useEffect(() => {
    if (!plan || !looked) return;
    let gone = false;
    const { from } = plan;
    const query = `lat=${from.lat}&lng=${from.lng}&siteLat=${looked.lat}&siteLng=${looked.lng}`;
    const learn = (ways: SiteGround["ways"] | "unknown") => gone || setGrounds((all) => new Map(all).set(looked, ways));
    api<SiteGround>(`/field/site?${query}`).then(
      ({ ways }) => learn(ways),
      () => learn("unknown"),
    );
    return () => {
      gone = true;
    };
  }, [plan, looked]);

  // The map shows the places over the card, however many lines there are in it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the words in the card make it higher
  useLayoutEffect(() => {
    const hall = card.current?.parentElement?.getBoundingClientRect();
    const box = card.current?.getBoundingClientRect();
    if (!hall || !box || !plan) return;
    const aside = hall.right - box.right < 60 && box.left - hall.left > 60;
    const [bottom, right] = [hall.bottom - (aside ? box.bottom : box.top), aside ? hall.right - box.left : 0];
    setRoom((was) =>
      was && Math.abs(was.bottom - bottom) + Math.abs(was.right - right) < 36 ? was : { bottom, right },
    );
  }, [plan, names, said, grounds]);

  const turn = (by: number) => {
    if (!plan) return;
    sound.play("tap");
    setAt((at + by + plan.sites.length) % plan.sites.length);
  };
  const place = async () => {
    const site = plan?.sites[at];
    if (!plan || !site) return;
    setBusy(true);
    setSaid(null);
    try {
      await tellWhere();
      await api(moving ? "/castle/relocate" : "/castle", { method: "POST", body: { ...plan.from, site } });
      setDone(true);
      setTimeout(() => {
        sound.play("breach", { volume: 0.5 });
        sound.shake(60);
      }, 420);
      setTimeout(onPlaced, STANDS_MS);
    } catch (error) {
      setSaid(troubleText(error));
      setBusy(false);
      // Somebody was faster, or the player has walked on: there are other places now.
      if (error instanceof ApiError && ["site_gone", "too_far"].includes(error.code)) void ask();
    }
  };

  const site = plan?.sites[at];
  if (!plan || !site) {
    return (
      <section className="sites ui-panel">
        {onClose && <Leave onClose={onClose} />}
        <h2>{moving ? "Куди переїдемо?" : "Заклади замок"}</h2>
        {!moving && <p>Тут житимуть твої бійці й збиратиметься золото.</p>}
        {said ? (
          <p role="alert">{said}</p>
        ) : nation === null ? null : known ? (
          <p role="status">Дозорці шукають місце…</p>
        ) : (
          <p>
            Гра ще не знає, де ти. Відкрий <a href="#/">мапу</a> і дозволь місцезнаходження.
          </p>
        )}
        {nation === null ? (
          <a className="fb-main" href="#/battles/army">
            Спершу обери, за кого ти
          </a>
        ) : (
          said && (
            <button
              type="button"
              className="fb-main"
              onClick={() => {
                setSaid(null);
                void ask();
              }}
            >
              Ще раз
            </button>
          )
        )}
      </section>
    );
  }
  const name = names[at];
  const ways = grounds.get(site);
  return (
    <>
      <Suspense fallback={null}>
        <SiteMap
          here={plan.from}
          face={face.url}
          sites={plan.sites}
          at={at}
          old={moving}
          done={done}
          room={room}
          onPick={(i) => {
            if (busy) return;
            sound.play("tap");
            setAt(i);
          }}
          onNames={setNames}
        />
      </Suspense>
      <section ref={card} className="sites ui-panel">
        {onClose && !busy && <Leave onClose={onClose} />}
        <small className="sites-ask">{moving ? "Куди переїдемо?" : "Де стане твій замок?"}</small>
        <header>
          <button
            type="button"
            className="fb-round"
            aria-label="Попереднє місце"
            disabled={busy}
            onClick={() => turn(-1)}
          >
            <Icon name="back" />
          </button>
          <div aria-live="polite">
            <h2>{name?.street ?? `Місце ${at + 1} з ${plan.sites.length}`}</h2>
            <small>
              {far(distanceMeters(plan.from, site))} від тебе
              {name?.near && `, поруч ${name.near}`}
            </small>
          </div>
          <button
            type="button"
            className="fb-round"
            aria-label="Наступне місце"
            disabled={busy}
            onClick={() => turn(1)}
          >
            <Icon name="back" />
          </button>
        </header>
        {ways !== "unknown" && (
          <p className="sites-ways">{ways === undefined ? "Дивимось, звідки сюди підступити…" : besiegedFrom(ways)}</p>
        )}
        <p>
          {moving
            ? "Будинки, бійці й золото переїдуть із тобою. Мури розберуть, їхня ціна вернеться."
            : "На мапі замок бачать усі. Де живеш ти, не видно нікому."}
        </p>
        {said && <p role="alert">{said}</p>}
        <button type="button" className="fb-main" disabled={busy} onClick={place}>
          {busy ? <Labour /> : moving ? "Перенести сюди" : "Закласти тут"}
        </button>
        <small>
          {moving
            ? `Далі переїхати можна буде за ${many(rules.relocateCooldownDays, ["день", "дні", "днів"])}.`
            : "Не сподобається, перенесеш із ратуші: перший раз вільно."}
        </small>
      </section>
    </>
  );
}
