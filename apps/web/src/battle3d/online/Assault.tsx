import type { FieldBattleReply, FieldResult, LairAttack } from "@atlas/battle/field";
import type { ArmyView, BattleFormatId, NextBattle } from "@atlas/shared";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Alarm } from "../../ui/Alarm";
import { hrefOf } from "../../ui/GameNav";
import { Price } from "../../ui/Resource";
import { Ring } from "../../ui/Ring";
import { troubleText } from "../../ui/trouble";
import { BigCard } from "../BigCard";
import { type Roster, rules } from "../data";
import { Icon } from "../icons";
import { worthOf } from "../SquadPicker";
import { type OwnSquad, strongest, within } from "../squads";
import { Weigh } from "../Weigh";
import { server } from "./api";
import { leaderFor, OwnArmy } from "./OwnArmy";
import { wish } from "./wish";
import "../battle3d.css";
import "../march.css";

/** The longest a battle can last, by the rules: "до 8 хв", "до 4 год". */
function longest(format: BattleFormatId): string {
  const { tickSeconds = 0, maxTicks = 0 } = rules.formats[format] ?? {};
  const minutes = Math.ceil((tickSeconds * maxTicks) / 60);
  return minutes < 90 ? `до ${minutes} хв` : `до ${Math.ceil(minutes / 60)} год`;
}
export const lengths: Record<BattleFormatId, string> = {
  quick: longest("quick"),
  medium: longest("medium"),
  long: longest("long"),
};

/** What a defeat costs: said before the battle, not after it. */
export const comesBack = ({ novice, returnShare }: NextBattle): string =>
  novice > 0
    ? `Перші битви прощають: вернеться ${returnShare} зі 100 полеглих. Таких битв лишилось ${novice}.`
    : returnShare === 50
      ? "Половина полеглих вернеться пораненими, решта ні."
      : `Вернеться ${returnShare} зі 100 полеглих.`;

type Loot = FieldResult["loot"];

export interface Target {
  name: string;
  level?: number;
  /** Their strength, or how it follows ours where both sides come out evenly. */
  worth: number | ((own: number) => number);
  /** Whose strength it is, on the beam. */
  foeName?: string;
  format: BattleFormatId;
  problem: string | null;
  /** How to beat them, in a line under the name. */
  hint?: string;
  /** The place with those who hold it, once they are known. */
  art?: ReactNode;
  /** Who waits there, as far as it can be seen: every kind once. */
  foes?: ReadonlyArray<{ troop: string; count?: number }>;
  /** What a victory pays, and what comes on top of it. */
  loot?: Loot;
  more?: { text: string; loot: Loot };
  /** An army no stronger than this carries more away. */
  bold?: { worth: number; loot: Loot };
  /** What else there is to know before going in. */
  about?: ReactNode;
  /** What a defeat costs, where it is not the usual. */
  cost?: string;
}

const sum = (a: Loot, b: Loot): Loot => {
  const all = { ...a };
  for (const [id, n] of Object.entries(b) as Array<[keyof Loot, number]>) all[id] = (all[id] ?? 0) + n;
  return all;
};

/** A place on the map the player stands at, and the squads that go in. */
export function Assault(p: {
  known: Roster;
  /** The place itself, behind the page. */
  art: ReactNode;
  /** Asks the server about the place; the same function as long as the place is the same. */
  look: () => Promise<Target>;
  attack: (attack: LairAttack) => Promise<FieldBattleReply>;
  verb: string;
  onStarted: (reply: FieldBattleReply) => Promise<void>;
}) {
  const { known, look } = p;
  const [target, setTarget] = useState<Target | null>(null);
  const [army, setArmy] = useState<ArmyView | null>(null);
  const [chosen, setChosen] = useState<OwnSquad[] | null>(null);
  const [leader, setLeader] = useState<string | null>(null);
  const [card, setCard] = useState<string | null>(null);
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

  const all = useMemo(() => strongest(army?.army ?? {}, known.troops, army?.bands), [army, known]);
  const squads = chosen ?? all;
  if (!target || !army) {
    return (
      <>
        <div className="ui-scene">{p.art}</div>
        <div className="fb-hall-body">{said ? <Alarm text={said} onRetry={load} /> : <p>Розвідка йде…</p>}</div>
      </>
    );
  }

  const { bold, loot, foes = [], hint } = target;
  const few = bold ? within(all, known.troops, bold.worth) : [];
  const worth = worthOf(squads, known);
  const theirs = typeof target.worth === "function" ? target.worth(worth) : target.worth;
  const isBold = bold !== undefined && squads.length > 0 && worth <= bold.worth;
  // Nothing to choose when the whole army is small enough, or no squad is.
  const offers = few.length > 0 && few.length < all.length;

  const go = async () => {
    setBusy(true);
    setSaid(null);
    try {
      const leads = leaderFor(army.leaders, leader);
      await p.onStarted(await p.attack({ squads: [...squads], ...(leads ? { leader: leads.id } : {}) }));
    } catch (error) {
      setSaid(troubleText(error));
      setBusy(false);
      void load();
    }
  };
  return (
    <>
      <div className="ui-scene">{target.art ?? p.art}</div>
      <div className="fb-hall-body as">
        <header>
          {foes.length > 0 && (
            <ul className="as-foes" aria-label="Хто там">
              {foes.map((s) => (
                <li key={s.troop}>
                  <button type="button" onClick={() => setCard(s.troop)}>
                    <Ring url={known.portraits[s.troop]} side="foe" />
                    {s.count === undefined ? (
                      <span className="ui-unseen">{known.troops[s.troop]?.name}</span>
                    ) : (
                      <b>
                        <span className="ui-unseen">{known.troops[s.troop]?.name} </span>
                        {s.count}
                      </b>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div>
            <h1>{target.name}</h1>
            {target.level && <i className="ui-seal">{target.level}</i>}
            <span>
              <Icon name="time" size={18} />
              {lengths[target.format]}
            </span>
          </div>
          {hint && <p>{hint}</p>}
        </header>
        <section className="ui-panel">
          {worth + theirs > 0 && <Weigh own={worth} foe={theirs} foeName={target.foeName ?? "Вороги"} />}
          {target.about}
          {loot && (
            <div className="as-loot">
              <h2>Здобич</h2>
              <Price of={isBold ? sum(loot, bold.loot) : loot} />
              {target.more && (
                <p>
                  <Price of={target.more.loot} /> {target.more.text}
                </p>
              )}
            </div>
          )}
          {army.nation === null ? (
            <p className="fb-hint">Обери фракцію, і перші бійці твої.</p>
          ) : (
            <>
              {offers && (
                <div className="fb-segment" role="radiogroup" aria-label="Скільки війська йде">
                  {[false, true].map((small) => (
                    // biome-ignore lint/a11y/useSemanticElements: a segmented switch, not a dot with a label
                    <button
                      key={String(small)}
                      type="button"
                      role="radio"
                      aria-checked={small === isBold}
                      className={small === isBold ? "on" : ""}
                      onClick={() => setChosen(small ? few : null)}
                    >
                      {small ? "Малий загін" : "Усі"}
                      {small && <small>здобич більша</small>}
                    </button>
                  ))}
                </div>
              )}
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
            </>
          )}
          <p className="fb-hint">{target.cost ?? comesBack(army.next)}</p>
        </section>
      </div>
      <footer className="cp-keys as-keys">
        {(said || target.problem) && <p role="alert">{said ?? target.problem}</p>}
        {all.length > 0 ? (
          <button
            type="button"
            className="fb-main wide"
            disabled={busy || target.problem !== null || squads.length === 0}
            onClick={go}
          >
            {busy ? "Шукаємо поле…" : p.verb}
          </button>
        ) : (
          <a
            className="fb-main wide"
            href={hrefOf.army}
            onClick={() => {
              if (army.nation === null) wish.back = window.location.hash;
            }}
          >
            {army.nation === null ? "Обрати фракцію" : "До війська"}
          </a>
        )}
      </footer>
      {card && (
        <BigCard
          id={card}
          known={known}
          among={foes.map((s) => s.troop)}
          onTurn={setCard}
          onClose={() => setCard(null)}
        />
      )}
    </>
  );
}
