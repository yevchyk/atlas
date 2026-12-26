import { type FieldBattleReply, visited } from "@atlas/battle/field";
import { type ArmyView, type BattleFormatId, type FieldScenario, foeAt, stakedLoot, stakeOf } from "@atlas/shared";
import { useState } from "react";
import { Price } from "../../ui/Resource";
import { Sheet } from "../../ui/Sheet";
import { troubleText } from "../../ui/trouble";
import { bossOf } from "../boss";
import { type Roster, rewards, stakes } from "../data";
import { Icon } from "../icons";
import { worthOf } from "../SquadPicker";
import { facesOf, Versus } from "../Versus";
import { Weigh } from "../Weigh";
import { nations } from "../words";
import { comesBack } from "./Assault";
import { server } from "./api";
import { NoLeader, OwnArmy, useMarch } from "./OwnArmy";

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
  army: ArmyView;
  onStarted: (reply: FieldBattleReply) => Promise<void>;
  /** The server has said no: what it knows may have changed. */
  onRefused: () => void;
  onClose: () => void;
}) {
  const { scenario, known, army } = p;
  const { nation } = army;
  const { leads, lead, march, all, chosen, choose } = useMarch(army, known);
  // With nobody at home there is still somebody else's army to lead.
  const [own, setOwn] = useState(all.length > 0);
  const [stake, setStake] = useState(stakeOf({ stakes }).id);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const squads = chosen ?? all;
  const worth = worthOf(squads, known);
  /**
   * How much the enemy weighs against us on this ground: behind walls we hold more of them, and the server sends
   * more of them. It is what the odds are, not how many heads there will be.
   */
  const foeWorth = Math.round((worth * foeAt(stakeOf({ stakes }, stake), army.next.foeShare)) / 1_000) * 10;
  const go = async () => {
    setBusy(true);
    setSaid(null);
    try {
      await p.onStarted(
        await server.start({
          scenario: scenario.id,
          army: own ? "own" : "scenario",
          format: scenario.format,
          squads: own ? squads : [],
          ...(own && leads ? { leader: leads.id } : {}),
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
          {squads.length > 0 && !leads && <NoLeader leaders={army.leaders} />}
          {squads.length > 0 && <Stakes format={scenario.format} at={stake} onPick={setStake} />}
          <p className="fb-hint">Програш: здобичі не буде. {comesBack(army.next)}</p>
          <OwnArmy
            army={army}
            known={known}
            march={march}
            squads={squads}
            onSquads={choose}
            leads={leads}
            onLeader={lead}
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
