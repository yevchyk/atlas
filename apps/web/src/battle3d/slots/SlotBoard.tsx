import {
  type ArmyView,
  type BandView,
  CASTLE,
  GATE,
  moveSquad,
  type PlaceRules,
  type Places,
  type SlotRules,
  type SlotSpot,
  type SlotSquad,
  slotSize,
  splitSquad,
  troopWorth,
} from "@atlas/shared";
import { useEffect, useRef, useState } from "react";
import { sound } from "../../sound/player";
import { signOf } from "../../ui/art";
import { Ring } from "../../ui/Ring";
import { clock, many } from "../../ui/words";
import { faceOfBand, Stripes } from "../band";
import { type Roster, slotRules } from "../data";
import { Icon } from "../icons";
import { portraitOf } from "../portraits";
import "../battle3d.css";
import "./slots.css";

/** Those who stand somewhere: what the board needs to know of an army. */
export type Standings = Pick<ArmyView, "holders" | "gate" | "leaders" | "barracks">;

const placesOf = ({ holders, gate }: Standings): Places => ({
  ...Object.fromEntries(holders.map((h) => [h.id, h.here])),
  [GATE]: gate,
});

/** So many in a row that a second row is as full as the first one. */
const inRow = (most: number): number => (most <= 7 ? 7 : Math.ceil(most / 2));

/** What a better building will bring; null when there is nothing better, or no castle to build it in. */
function nextPlaces(level: number): string | null {
  const next = slotRules.levels[level];
  if (level === 0 || !next) return null;
  const forms = ["місце", "місця", "місць"] as const;
  const [hero, castle] = [many(next.hero, forms), many(next.castle, forms)];
  return `Казарма ${level + 1} рівня: ${hero === castle ? `${hero} кожному` : `герою ${hero}, замку ${castle}`}.`;
}

/**
 * Heroes, the castle and the gate beside one another, squad by squad. A touch takes a squad up, a touch on another
 * place puts it there: on a free one, together with those of its kind, or instead of somebody else.
 */
export function SlotBoard(p: {
  army: Standings;
  bands: readonly BandView[];
  known: Roster;
  busy?: boolean | undefined;
  /** The rules of the content, unless a try-out has others. */
  rules?: SlotRules;
  onPlaces: (places: Places) => void;
  /** They go for good. */
  onRelease: (squad: SlotSquad & { holder: string }) => void;
  /** A card of those in the squad that is held. */
  onOpen?: (squad: SlotSquad) => void;
}) {
  const { army, bands, known } = p;
  /** What the hands have done and the server has not confirmed yet. */
  const [done, setDone] = useState<{ on: Standings; places: Places } | null>(null);
  const [held, setHeld] = useState<SlotSpot | null>(null);
  /** The question whether they really go. */
  const [sure, setSure] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // What can be done with a squad opens over the lowest row: the squad itself stays in sight.
  useEffect(() => {
    if (held) box.current?.querySelector(".sl-one.on")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [held]);
  const places = done?.on === army ? done.places : placesOf(army);
  const holderOf = (id: string) => army.holders.find((h) => h.id === id);
  const rules: PlaceRules = {
    free: (id) => {
      const h = holderOf(id);
      return h ? Math.max(0, h.most - h.away.length - (places[id]?.length ?? 0)) : 0;
    },
    locked: (id) => id !== CASTLE && (holderOf(id)?.away.length ?? 0) > 0,
    size: slotSize(known.troops, p.rules ?? slotRules),
  };
  const squad = held ? places[held.holder]?.[held.at] : undefined;
  const bandOf = (s: SlotSquad) => bands.find((b) => b.id === s.band);
  const nameOf = (s: SlotSquad) => bandOf(s)?.name ?? known.troops[s.troop]?.name ?? s.troop;

  const hold = (spot: SlotSpot | null) => {
    setSure(false);
    setHeld(spot);
  };
  const put = (next: Places | null) => {
    if (!next) return;
    sound.play("tap");
    setDone({ on: army, places: next });
    hold(null);
    p.onPlaces(next);
  };
  const touch = (spot: SlotSpot) => {
    if (p.busy) return;
    if (held && squad) {
      if (held.holder === spot.holder && held.at === spot.at) return hold(null);
      const next = moveSquad(places, held, spot, rules);
      if (next) return put(next);
    }
    if (places[spot.holder]?.[spot.at]) {
      sound.play("tap");
      hold(spot);
    }
  };

  const tile = (holder: string, s: SlotSquad, at: number) => {
    const band = bandOf(s);
    const url = known.portraits[s.troop];
    const on = held?.holder === holder && held.at === at;
    const goal = !on && squad && held && moveSquad(places, held, { holder, at }, rules) !== null;
    return (
      <li key={at}>
        <button
          type="button"
          className={`sl-one ${on ? "on" : goal ? "goal" : ""}`}
          aria-pressed={on}
          aria-label={`${nameOf(s)}, ${s.count}`}
          onClick={() => touch({ holder, at })}
        >
          {url && <img src={url} alt="" loading="lazy" draggable={false} />}
          {band && <Stripes rank={faceOfBand(band).rank} />}
          <b>{s.count}</b>
        </button>
      </li>
    );
  };

  const row = (id: string, name: string, face: string | null | undefined, state: string | null) => {
    const holder = holderOf(id);
    if (!holder) return null;
    const here = places[id] ?? [];
    const free = rules.free(id);
    const open = squad !== undefined && held?.holder !== id && free > 0 && !rules.locked(id);
    return (
      <section key={id} className="sl-row" aria-label={name}>
        <h3>
          <Ring url={face} side="own" />
          <span>
            {name}
            {state && <small>{state}</small>}
          </span>
          <b>
            {here.length + holder.away.length}/{holder.most}
          </b>
        </h3>
        <ul style={{ gridTemplateColumns: `repeat(${inRow(holder.most)}, minmax(0, 1fr))` }}>
          {here.map((s, at) => tile(id, s, at))}
          {holder.away.map((s, at) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: those who are away keep their order
            <li key={`away-${at}`}>
              <span className="sl-one away" title={`${nameOf(s)}: у битві`}>
                {known.portraits[s.troop] && <img src={known.portraits[s.troop]} alt="" draggable={false} />}
                <Icon name="swords" size={16} />
                <b>{s.count}</b>
              </span>
            </li>
          ))}
          {Array.from({ length: free }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: free places are all alike
            <li key={`free-${i}`}>
              <button
                type="button"
                className={`sl-free ${open ? "goal" : ""}`}
                aria-label={`${name}: вільне місце`}
                disabled={!open}
                onClick={() => touch({ holder: id, at: here.length })}
              />
            </li>
          ))}
        </ul>
      </section>
    );
  };

  const gate = places[GATE] ?? [];
  const troop = squad && known.troops[squad.troop];
  const half = held && splitSquad(places, held, rules);
  const next = nextPlaces(army.barracks);
  return (
    <div className="sl" ref={box}>
      {gate.length > 0 && (
        <section className="sl-row gate" aria-label="За брамою">
          <h3>
            <Ring url={signOf("fort-gate")} side="foe" />
            <span>
              За брамою
              <small>Їм немає місця: не б'ються й не стережуть</small>
            </span>
            <b>{gate.length}</b>
          </h3>
          <ul style={{ gridTemplateColumns: "repeat(7, minmax(0, 1fr))" }}>{gate.map((s, at) => tile(GATE, s, at))}</ul>
        </section>
      )}
      {army.leaders.map((l) =>
        row(
          l.id,
          l.name,
          portraitOf(l.model),
          l.battleId ? "у битві" : l.outUntil ? `оговтається о ${clock(l.outUntil)}` : null,
        ),
      )}
      {row(
        CASTLE,
        army.barracks > 0 ? "Замок" : "Табір",
        signOf(army.barracks > 0 ? "fort-tower" : "tent"),
        army.barracks > 0 ? "ці стають на стіни в облогу" : null,
      )}
      {gate.length > 0 && next && <p className="fb-hint">{next}</p>}
      {squad && troop && held && (
        <section className="sl-held ui-panel" aria-label="Обраний загін">
          <p>
            <b>{nameOf(squad)}</b>
            <span>
              {many(squad.count, ["боєць", "бійці", "бійців"])}, сила {Math.round(troopWorth(troop, squad.count))}
            </span>
          </p>
          {sure ? (
            <div>
              <span>Підуть назавжди{squad.band ? ", разом з іменем" : ""}.</span>
              <button
                type="button"
                className="fb-quiet"
                disabled={p.busy}
                onClick={() => {
                  hold(null);
                  p.onRelease({ holder: held.holder, ...squad });
                }}
              >
                Відпустити
              </button>
              <button type="button" className="fb-quiet" onClick={() => setSure(false)}>
                Ні
              </button>
            </div>
          ) : (
            <div>
              {p.onOpen && (
                <button type="button" className="fb-quiet" onClick={() => p.onOpen?.(squad)}>
                  Картка
                </button>
              )}
              {half && (
                <button type="button" className="fb-quiet" disabled={p.busy} onClick={() => put(half)}>
                  Навпіл
                </button>
              )}
              <button type="button" className="fb-quiet" onClick={() => setSure(true)}>
                Відпустити
              </button>
            </div>
          )}
          {!sure && <small>Торкнись, куди їм стати: вільного місця чи іншого загону.</small>}
        </section>
      )}
    </div>
  );
}
