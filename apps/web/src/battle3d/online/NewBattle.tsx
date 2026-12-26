import { type FieldBattleReply, visited } from "@atlas/battle/field";
import {
  type Army,
  type BandView,
  type BattleFormatId,
  type FieldScenario,
  foeAt,
  type LeaderView,
  type NationId,
  type NextBattle,
  stakedLoot,
  stakeOf,
} from "@atlas/shared";
import { useMemo, useState } from "react";
import { Price } from "../../ui/Resource";
import { Sheet } from "../../ui/Sheet";
import { troubleText } from "../../ui/trouble";
import { bossOf } from "../boss";
import { type Roster, rewards, stakes } from "../data";
import { Icon } from "../icons";
import { worthOf } from "../SquadPicker";
import { type OwnSquad, strongest } from "../squads";
import { facesOf, Versus } from "../Versus";
import { Weigh } from "../Weigh";
import { nations } from "../words";
import { comesBack } from "./Assault";
import { server } from "./api";
import { leaderFor, NoLeader, OwnArmy } from "./OwnArmy";

export const mapSource = "Карта: © OpenStreetMap contributors, Overture Maps Foundation (ODbL)";
export const formatNames: Record<BattleFormatId, string> = { quick: "Швидка", medium: "Середня", long: "Довга" };

/** How strong an enemy the player asks for, and what each of them pays. */
function Stakes(p: { format: BattleFormatId; at: string; onPick: (id: string) => void }) {
  return (
    <div className="fb-stakes" role="radiogroup" aria-label="Наскільки сильний ворог">
      {stakes.map((s) => (
        // biome-ignore lint/a11y/useSemanticElements: a card with a prize on it, not a dot with a label
        <button
          key={s.id}
          type="button"
          role="radio"
          aria-checked={s.id === p.at}
          className={s.id === p.at ? "on" : ""}
          onClick={() => p.onPick(s.id)}
        >
          <Icon name={`stake-${s.id}`} size={30} />
          <b>{s.name}</b>
          <Price of={stakedLoot(rewards[p.format], s)} />
        </button>
      ))}
    </div>
  );
}

/** One field chosen on the table, and with whom to fight on it. */
export function NewBattle(p: {
  scenario: FieldScenario;
  /** The street it is on, when it is the player's own. */
  place?: string;
  known: Roster;
  home: Army;
  bands: readonly BandView[];
  nation: NationId | null;
  leaders: LeaderView[];
  next: NextBattle;
  onStarted: (reply: FieldBattleReply) => Promise<void>;
  /** The server has said no: what it knows may have changed. */
  onRefused: () => void;
  onClose: () => void;
}) {
  const { scenario, known, home, bands, nation, leaders } = p;
  // With nobody at home there is still somebody else's army to lead.
  const [own, setOwn] = useState(() => strongest(home, known.troops, bands).length > 0);
  const [chosen, setChosen] = useState<OwnSquad[] | null>(null);
  const [leader, setLeader] = useState<string | null>(null);
  const [stake, setStake] = useState(stakeOf({ stakes }).id);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const squads = useMemo(() => chosen ?? strongest(home, known.troops, bands), [chosen, home, bands, known]);
  const worth = worthOf(squads, known);
  /**
   * How much the enemy weighs against us on this ground: behind walls we hold more of them, and the server sends
   * more of them. It is what the odds are, not how many heads there will be.
   */
  const foeWorth = Math.round((worth * foeAt(stakeOf({ stakes }, stake), p.next.foeShare)) / 1_000) * 10;
  const go = async () => {
    setBusy(true);
    setSaid(null);
    try {
      const leads = own ? leaderFor(leaders, leader) : null;
      await p.onStarted(
        await server.start({
          scenario: scenario.id,
          army: own ? "own" : "scenario",
          format: scenario.format,
          squads: own ? squads : [],
          ...(leads ? { leader: leads.id } : {}),
          ...(own ? { stake } : {}),
        }),
      );
    } catch (error) {
      setSaid(troubleText(error));
      setBusy(false);
      p.onRefused();
    }
  };
  const told = own && nation ? visited(scenario, nations[nation]) : scenario;
  const [theirs, foe] = facesOf(told, known);
  // The one who will lead, or the best of those who go; the captain of a ready army only when it is that army.
  const leads = leaderFor(leaders, leader);
  const best = bossOf(squads, known.troops);
  const mine = own ? known.portraits[leads?.model ?? best?.troop ?? ""] : theirs;
  return (
    <Sheet
      title={scenario.name}
      art={<Versus {...(mine ? { own: mine } : {})} {...(foe ? { foe } : {})} />}
      actions={
        <button type="button" className="fb-main wide" disabled={busy || (own && squads.length === 0)} onClick={go}>
          На поле
        </button>
      }
      onClose={p.onClose}
    >
      <p>
        {p.place && <b>{p.place}. </b>}
        {told.about}
      </p>
      <div className="fb-segment" role="radiogroup" aria-label="Чиє військо">
        {[true, false].map((yours) => (
          // biome-ignore lint/a11y/useSemanticElements: a segmented switch, not a dot with a label
          <button
            key={String(yours)}
            type="button"
            role="radio"
            aria-checked={yours === own}
            className={yours === own ? "on" : ""}
            disabled={yours && nation === null}
            onClick={() => setOwn(yours)}
          >
            {yours ? "Своїм військом" : "Навчальна"}
          </button>
        ))}
      </div>
      {nation === null && <p className="fb-hint">Обери у «Війську», за кого ти, і матимеш своїх бійців.</p>}
      {own ? (
        <>
          {squads.length > 0 && <Weigh own={worth} foe={foeWorth} foeName="Їхня сила близько" />}
          {squads.length > 0 && !leads && <NoLeader leaders={leaders} />}
          {squads.length > 0 && <Stakes format={scenario.format} at={stake} onPick={setStake} />}
          <p className="fb-hint">Програш: здобичі не буде. {comesBack(p.next)}</p>
          <OwnArmy
            home={home}
            bands={bands}
            known={known}
            squads={squads}
            onSquads={setChosen}
            leaders={leaders}
            leader={leader}
            onLeader={setLeader}
          />
        </>
      ) : (
        <p className="fb-hint">
          Поведеш чуже військо: <b>{scenario[scenario.player].name}</b>. Без утрат і без здобичі.
        </p>
      )}
      {said && <p role="alert">{said}</p>}
    </Sheet>
  );
}
