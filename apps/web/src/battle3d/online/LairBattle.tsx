import type { FieldBattleReply, LairPreview } from "@atlas/battle/field";
import type { ArmyView, ResourceId } from "@atlas/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Mini } from "../BattleHall";
import type { Roster } from "../data";
import { resourceNames } from "../words";
import { server } from "./api";
import { leaderFor, OwnArmy, worthOf } from "./OwnArmy";
import { type OwnSquad, strongest } from "./squads";

const lengths = { quick: "до 40 хвилин", medium: "до 4 годин", long: "до доби" } as const;

/** How the armies compare, in words: the number alone says little to somebody who has not fought yet. */
function chances(own: number, foe: number): string {
  const share = own / Math.max(1, foe);
  if (share >= 1.6) return "Легка здобич";
  if (share >= 1.1) return "Ти сильніший";
  if (share >= 0.85) return "Сили рівні";
  return share >= 0.6 ? "Вони сильніші" : "Надто сильні для тебе";
}

/** Who sits in a lair the player stands at, and the squads that go in. */
export function LairBattle({
  id,
  known,
  onStarted,
}: {
  id: string;
  known: Roster;
  onStarted: (reply: FieldBattleReply) => Promise<void>;
}) {
  const [lair, setLair] = useState<LairPreview | null>(null);
  const [army, setArmy] = useState<ArmyView | null>(null);
  const [chosen, setChosen] = useState<OwnSquad[] | null>(null);
  const [leader, setLeader] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [preview, mine] = await Promise.all([server.lair(id), server.army()]);
      setLair(preview);
      setArmy(mine);
    } catch (error) {
      setSaid((error as Error).message);
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  const squads = useMemo(() => chosen ?? strongest(army?.army ?? {}, known.troops), [chosen, army, known]);
  if (!lair || !army)
    return <div className="fb-hall-body">{said ? <p role="alert">{said}</p> : <p>Розвідка йде…</p>}</div>;

  const go = async () => {
    setBusy(true);
    setSaid(null);
    try {
      const leads = leaderFor(army.leaders, leader);
      await onStarted(await server.attackLair(id, { squads, ...(leads ? { leader: leads.id } : {}) }));
    } catch (error) {
      setSaid((error as Error).message);
      setBusy(false);
      void load();
    }
  };
  const loot = Object.entries(lair.loot).map(([r, n]) => `${resourceNames[r as ResourceId].toLowerCase()} ${n}`);
  return (
    <>
      <div className="fb-hall-body">
        <section className="fb-army">
          <div className="fb-army-head">
            <h2>{lair.name}</h2>
            <span>сила {lair.worth}</span>
          </div>
          <div className="fb-cards">
            {lair.squads.map((s, i) => (
              <Mini
                // biome-ignore lint/suspicious/noArrayIndexKey: the same beasts may stand in the list twice
                key={`${s.troop}-${i}`}
                id={s.troop}
                known={known}
                count={s.count}
                mark={null}
                onTap={() => undefined}
              />
            ))}
          </div>
          <p className="fb-hint">
            Битва {lengths[lair.format]} на справжніх вулицях довкола лігва. Далі можеш іти собі: загони б'ються без
            тебе. Здобич: {loot.join(", ")}.
          </p>
        </section>
        <section className="fb-army">
          {army.nation === null ? (
            <p>Спершу обери фракцію у «Війську», і матимеш своїх бійців.</p>
          ) : (
            <OwnArmy
              home={army.army}
              known={known}
              squads={squads}
              onSquads={setChosen}
              leaders={army.leaders}
              leader={leader}
              onLeader={setLeader}
            />
          )}
        </section>
        {(said ?? lair.problem) && <p role="alert">{said ?? lair.problem}</p>}
      </div>
      <footer>
        <small>{squads.length > 0 && chances(worthOf(squads, known), lair.worth)}</small>
        <button
          type="button"
          className="fb-main"
          disabled={busy || lair.problem !== null || squads.length === 0}
          onClick={go}
        >
          {busy ? "Шукаємо поле…" : "Напасти"}
        </button>
      </footer>
    </>
  );
}
