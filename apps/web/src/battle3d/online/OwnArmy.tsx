import type { ArmyView, LeaderView } from "@atlas/shared";
import { useMemo, useState } from "react";
import { Ring } from "../../ui/Ring";
import { clock, many } from "../../ui/words";
import type { Roster } from "../data";
import { SquadPicker } from "../SquadPicker";
import { type March, marchOf, type OwnSquad, usualMarch } from "../squads";
import { giftBy, Skills } from "./Skills";

const isFree = (l: LeaderView) => l.battleId === null && l.outUntil === null;

const hereWith = ({ holders }: Pick<ArmyView, "holders">, id: string): number =>
  holders.find((h) => h.id === id)?.here.length ?? 0;

/** Who leads: the wanted one while they are free, otherwise the most experienced of those who have an army. */
export function leaderFor(army: Pick<ArmyView, "leaders" | "holders">, wanted: string | null): LeaderView | null {
  const free = army.leaders.filter(isFree);
  const armed = (l: LeaderView) => Number(hereWith(army, l.id) > 0);
  return free.find((l) => l.id === wanted) ?? free.sort((a, b) => armed(b) - armed(a) || b.level - a.level)[0] ?? null;
}

const nobody: Pick<ArmyView, "leaders" | "holders"> = { leaders: [], holders: [] };

/** The hero who leads, the squads that may go, and those that will. Another hero brings another army. */
export function useMarch(view: ArmyView | null, known: Roster) {
  const army = view ?? nobody;
  const [leader, lead] = useState<string | null>(null);
  const [chosen, setChosen] = useState<{ by: string | null; squads: OwnSquad[] } | null>(null);
  const leads = leaderFor(army, leader);
  const by = leads?.id ?? null;
  const march = useMemo(() => marchOf(army, by, known.troops), [army, by, known]);
  const all = useMemo(() => usualMarch(march, known.troops), [march, known]);
  return {
    leads,
    lead,
    march,
    /** Those who go when the player says nothing. */
    all,
    chosen: chosen?.by === by ? chosen.squads : null,
    choose: (squads: OwnSquad[]) => setChosen({ by, squads }),
  };
}

/** Said where the odds are weighed: without a hero a battle is another one, and when there will be a hero again. */
export function NoLeader({ leaders }: { leaders: readonly LeaderView[] }) {
  const back = leaders
    .flatMap((l) => (l.battleId === null && l.outUntil ? [l.outUntil] : []))
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  return (
    <p className="mr-alone" role="note">
      <b>Без героя:</b> жодних чарів і менше наказів.{back && ` Герой оговтається о ${clock(back)}.`}
    </p>
  );
}

/** The hero who leads a battle and the squads that go. */
export function OwnArmy(p: {
  army: ArmyView;
  known: Roster;
  march: March;
  squads: readonly OwnSquad[];
  onSquads: (squads: OwnSquad[]) => void;
  leads: LeaderView | null;
  onLeader: (id: string) => void;
}) {
  const { army, known, march, leads } = p;
  const [open, setOpen] = useState(false);
  const none = march.own.length + march.lent.length === 0;
  const anybody = army.gate.length > 0 || army.holders.some((h) => h.here.length > 0);
  if (none && !anybody) {
    return <p className="fb-hint">Удома нікого. Забери бійців із будівель у «Війську».</p>;
  }
  const resting = army.leaders.some((l) => l.outUntil !== null && hereWith(army, l.id) > 0);
  return (
    <>
      {leads ? (
        <button type="button" className="mr-lead" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Ring url={known.portraits[leads.model]} side="own" />
          <span>
            <b>{leads.name}</b>
            <small>
              веде, рівень {leads.level}
              {giftBy(leads.gift) && `, ${giftBy(leads.gift)?.name.toLowerCase()}`}
            </small>
          </span>
          <i aria-hidden="true" />
        </button>
      ) : null}
      {open && leads && (
        <div className="mr-leaders">
          <Skills of={leads} level={leads.level} />
          {/* One free leader is no choice. */}
          {army.leaders.length > 1 && (
            <div className="fb-leaders" role="radiogroup" aria-label="Хто веде">
              {army.leaders.map((l) => {
                const url = known.portraits[l.model];
                return (
                  // biome-ignore lint/a11y/useSemanticElements: a leader is chosen by the face, not by a dot
                  <button
                    key={l.id}
                    type="button"
                    role="radio"
                    aria-checked={l.id === leads.id}
                    className={l.id === leads.id ? "on" : ""}
                    disabled={!isFree(l)}
                    onClick={() => p.onLeader(l.id)}
                  >
                    {url ? <img src={url} alt="" /> : <span />}
                    <span>
                      <b>{l.name}</b>
                      <small>
                        {l.battleId
                          ? "веде іншу битву"
                          : l.outUntil
                            ? `оговтається о ${clock(l.outUntil)}`
                            : `рівень ${l.level}, ${many(hereWith(army, l.id), ["загін", "загони", "загонів"])}`}
                      </small>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      {none ? (
        <p className="fb-hint">З цим героєм нікого, і в замку теж. Дай йому загони у «Війську».</p>
      ) : (
        <SquadPicker
          title="У похід"
          say="Торкнись загону, щоб узяти його чи лишити вдома"
          march={march}
          lentTitle={resting ? "Із замку й від героїв, що оговтуються" : "Із замку"}
          bands={army.bands}
          known={known}
          squads={p.squads}
          onSquads={p.onSquads}
        />
      )}
    </>
  );
}
