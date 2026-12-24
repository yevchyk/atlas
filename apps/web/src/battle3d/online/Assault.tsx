import type { FieldBattleReply, FieldResult, LairAttack } from "@atlas/battle/field";
import type { ArmyView, BattleFormatId, NextBattle } from "@atlas/shared";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Alarm } from "../../ui/Alarm";
import { Price } from "../../ui/Resource";
import { troubleText } from "../../ui/trouble";
import { type Roster, rules } from "../data";
import { worthOf } from "../SquadPicker";
import { type OwnSquad, strongest, within } from "../squads";
import { server } from "./api";
import { leaderFor, OwnArmy } from "./OwnArmy";
import "../battle3d.css";
import "../result.css";

/** The longest a battle can last, by the rules: "до 8 хвилин", "до 4 годин". */
function longest(format: BattleFormatId): string {
  const { tickSeconds = 0, maxTicks = 0 } = rules.formats[format] ?? {};
  const minutes = Math.ceil((tickSeconds * maxTicks) / 60);
  return minutes < 90 ? `до ${minutes} хвилин` : `до ${Math.ceil(minutes / 60)} годин`;
}
export const lengths: Record<BattleFormatId, string> = {
  quick: longest("quick"),
  medium: longest("medium"),
  long: longest("long"),
};

/** How the armies compare, in words: the number alone says little to somebody who has not fought yet. */
export function chances(own: number, foe: number): string {
  const share = own / Math.max(1, foe);
  if (share >= 1.6) return "Легка здобич";
  if (share >= 1.1) return "Ти сильніший";
  if (share >= 0.85) return "Сили рівні";
  return share >= 0.6 ? "Вони сильніші" : "Надто сильні для тебе";
}

/** What a defeat costs: said before the battle, not after it. */
export const comesBack = ({ novice, returnShare }: NextBattle): string =>
  novice > 0
    ? `Перші битви прощають: вернеться ${returnShare} зі 100 полеглих. Таких битв лишилось ${novice}.`
    : returnShare === 50
      ? "Половина полеглих вернеться пораненими, решта ні."
      : `Вернеться ${returnShare} зі 100 полеглих.`;

export interface Target {
  name: string;
  level?: number;
  owner?: string;
  worth: number;
  format: BattleFormatId;
  problem: string | null;
  /** An army no stronger than this carries more away. */
  bold?: { worth: number; loot: FieldResult["loot"] };
  /** Who and what is there, and what the battle costs and brings. */
  about: ReactNode;
}

/** A place on the map the player stands at, and the squads that go in. */
export function Assault(p: {
  known: Roster;
  /** The place itself, behind the page. */
  art: ReactNode;
  /** Asks the server about the place; the same function as long as the place is the same. */
  look: () => Promise<Target>;
  attack: (attack: LairAttack) => Promise<FieldBattleReply>;
  verb: string;
  /** What a victory brings, when nothing stands in the way. */
  hint?: string;
  onStarted: (reply: FieldBattleReply) => Promise<void>;
}) {
  const { known, look } = p;
  const [target, setTarget] = useState<Target | null>(null);
  const [army, setArmy] = useState<ArmyView | null>(null);
  const [chosen, setChosen] = useState<OwnSquad[] | null>(null);
  const [leader, setLeader] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  const load = useCallback(async () => {
    setSaid(null);
    try {
      const [there, mine] = await Promise.all([look(), server.army()]);
      setTarget(there);
      setArmy(mine);
    } catch (error) {
      setSaid(troubleText(error));
    }
  }, [look]);
  useEffect(() => {
    void load();
  }, [load]);

  const squads = useMemo(() => chosen ?? strongest(army?.army ?? {}, known.troops, army?.bands), [chosen, army, known]);
  if (!target || !army) {
    return (
      <>
        <div className="ui-scene">{p.art}</div>
        <div className="fb-hall-body">{said ? <Alarm text={said} onRetry={load} /> : <p>Розвідка йде…</p>}</div>
      </>
    );
  }

  const { bold } = target;
  const all = strongest(army.army, known.troops, army.bands);
  const few = bold ? within(all, known.troops, bold.worth) : [];
  const isBold = bold !== undefined && squads.length > 0 && worthOf(squads, known) <= bold.worth;
  // Nothing to choose when the whole army is small enough, or no squad is.
  const offers = bold && few.length > 0 && few.length < all.length;

  const go = async () => {
    setBusy(true);
    setSaid(null);
    try {
      const leads = leaderFor(army.leaders, leader);
      await p.onStarted(await p.attack({ squads, ...(leads ? { leader: leads.id } : {}) }));
    } catch (error) {
      setSaid(troubleText(error));
      setBusy(false);
      void load();
    }
  };
  return (
    <>
      <div className="ui-scene">{p.art}</div>
      <div className="fb-hall-body fb-assault">
        <section className="ui-panel">
          <header>
            <h1>
              {target.name}
              {target.level && <i className="ui-seal">{target.level}</i>}
            </h1>
            {target.owner && <span>{target.owner}</span>}
            <p className="fb-odds">
              сила <b>{target.worth}</b>
              {squads.length > 0 && <em>{chances(worthOf(squads, known), target.worth)}</em>}
              <em>{lengths[target.format]}</em>
            </p>
          </header>
          {target.about}
          {army.nation === null ? (
            <p>Спершу обери фракцію у «Війську», і матимеш своїх бійців.</p>
          ) : (
            <div className="fb-army">
              <OwnArmy
                home={army.army}
                bands={army.bands}
                known={known}
                squads={squads}
                onSquads={setChosen}
                leaders={army.leaders}
                leader={leader}
                onLeader={setLeader}
              />
              {offers && (
                <button
                  type="button"
                  className="fb-bold"
                  aria-pressed={isBold}
                  onClick={() => setChosen(isBold ? null : few)}
                >
                  <span>
                    <b>Малим загоном</b>
                    <small>сила до {bold.worth}, більше залежить від наказів</small>
                  </span>
                  <span className="fb-bold-more">
                    + <Price of={bold.loot} />
                  </span>
                </button>
              )}
            </div>
          )}
          <footer>
            {said || target.problem ? (
              <p role="alert">{said ?? target.problem}</p>
            ) : (
              <p className="fb-hint">
                {p.hint && `${p.hint} `}
                {comesBack(army.next)}
              </p>
            )}
            <button
              type="button"
              className="fb-main wide"
              disabled={busy || target.problem !== null || squads.length === 0}
              onClick={go}
            >
              {busy ? "Шукаємо поле…" : p.verb}
            </button>
          </footer>
        </section>
      </div>
    </>
  );
}
