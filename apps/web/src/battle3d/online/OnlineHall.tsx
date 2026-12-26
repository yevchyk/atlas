import type { FieldBattleReply, FieldStage } from "@atlas/battle/field";
import type { FieldMap } from "@atlas/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError } from "../../api";
import { refreshWallet, useWallet } from "../../economy/wallet";
import { meetGuard, taken } from "../../map/guards";
import { Alarm } from "../../ui/Alarm";
import { hrefOf } from "../../ui/GameNav";
import { tell } from "../../ui/news";
import { Told, troubleText } from "../../ui/trouble";
import { Wallet } from "../../ui/Wallet";
import { tryOutScenario } from "../BattleHall";
import { loadMap, type OwnFighter, type Roster, roster, scenarios, sources } from "../data";
import { FieldBattle } from "../FieldBattle";
import { Forge, type ForgeStore } from "../forge/Forge";
import { type FieldGame, playedHere, WatchedFieldGame } from "../game";
import { HallHead, type Page } from "../HallHead";
import { Icon } from "../icons";
import { FirstBattle } from "../school/FirstBattle";
import { learned } from "../school/learned";
import { server } from "./api";
import { CastleSiege } from "./CastleSiege";
import { DuelPage } from "./DuelPage";
import { GuardBattle } from "./GuardBattle";
import { LairBattle } from "./LairBattle";
import { NightPage } from "./Night";
import { OnlineArmy } from "./OnlineArmy";
import { OnlineBattles } from "./OnlineBattles";
import { OnlineCastle } from "./OnlineCastle";
import { RemoteFieldGame } from "./remote";
import { seenTick, setSeenTick } from "./seen";
import { wish } from "./wish";
import "../battle3d.css";

const captainsGift = async () => ({ loot: await server.lesson(), say: "Дарунок Яреми на перший дім" });

interface Running {
  map: FieldMap;
  scenario: FieldStage;
  roster: Roster;
  game: FieldGame;
  /** It began at a place on the map, so the way out leads there. */
  outside?: boolean;
  /** A friendly one: afterwards the way leads to the yard of the other player. */
  friendly?: boolean;
}

type Stored = Awaited<ReturnType<typeof server.fighters>>;
/** Lent armies travel with the game; the field of any other battle, and who meets whom, comes from the server once. */
async function stageFor({ id, kind, scenario, army }: FieldBattleReply): Promise<{ map: FieldMap; stage: FieldStage }> {
  const stage = scenarios.find((s) => s.id === scenario);
  if (kind !== "scenario" || army === "own" || stage?.home) return server.stage(id);
  if (!stage) throw new Told("Ця битва відбувається на полі, якого ця версія гри не знає. Онови сторінку.");
  return { map: await loadMap(stage.map), stage };
}

const givenOut = (list: Stored): OwnFighter[] => list.filter((f) => !f.retired).map((f) => f.fighter);

/**
 * The big battles of a player: battles, army and fighters live on the server. The forge opens only for an
 * admin; hiding the tab is a courtesy, the server refuses everybody else anyway.
 */
export function OnlineHall({
  admin,
  open,
  lair,
  castle,
  duel,
  sight,
  first = false,
  night = false,
  page = "battles",
  tab,
}: {
  admin: boolean;
  /** A battle to go to at once. */
  open?: string;
  /** A lair on the map the player is about to attack. */
  lair?: string;
  /** Somebody's castle they are about to besiege. */
  castle?: string;
  /** Somebody's castle they are about to meet friends at. */
  duel?: string;
  /** A sight of the city whose guard they are about to change. */
  sight?: string;
  /** The first battle, with the captain at the player's side. */
  first?: boolean;
  /** The player's own castle at night. */
  night?: boolean;
  page?: Page;
  /** What of the army to open first. */
  tab?: string | undefined;
}) {
  const [forged, setForged] = useState<Stored | null>(null);
  const [running, setRunning] = useState<Running | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const balances = useWallet();
  // Battles, buildings and walls all move the purse; every page starts with a true one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page or the end of a battle is the reason to ask
  useEffect(() => void refreshWallet(), [page, running === null]);

  const load = useCallback(() => {
    setTrouble(null);
    server
      .fighters()
      .then(setForged)
      .catch(() => setTrouble("Немає зв'язку з сервером."));
  }, []);
  useEffect(load, [load]);

  // Everybody's figures are needed on the field, retired ones too; only those given out are shown in the army.
  const known = useMemo(
    () =>
      roster(
        [],
        (forged ?? []).map((f) => f.fighter),
      ),
    [forged],
  );
  const from = useMemo(() => sources(givenOut(forged ?? [])), [forged]);

  const enter = useCallback(
    async (reply: FieldBattleReply) => {
      const { map, stage } = await stageFor(reply);
      const game = new RemoteFieldGame(map, stage, known.context, reply);
      game.onSeen = (tick) => {
        const over = game.phase === "over";
        setSeenTick(reply.id, over ? null : tick);
        const guard = game.result?.guard;
        if (over && guard && reply.sight) {
          meetGuard(reply.sight, guard.after, taken(guard));
          wish.sight = reply.sight;
        }
        // Whoever has led a real battle to its end has nothing to learn in the first one.
        if (over && reply.mine) learned.set();
      };
      // The address becomes that of the battle: a page that is loaded again comes back to it.
      window.history.replaceState(null, "", `#/battles/${reply.id}`);
      const friendly = reply.kind === "duel";
      setRunning({
        ...{ map, scenario: stage, roster: known, game, friendly },
        outside: reply.kind !== "scenario" && reply.mine,
      });
    },
    [known],
  );
  const openBattle = useCallback(
    async (id: string) => {
      setTrouble(null);
      try {
        await enter(await server.battle(id, seenTick(id)));
      } catch (error) {
        // An old link: there is nothing to try again, the hall is a better place than its ruins.
        if (error instanceof ApiError && error.status === 404) {
          tell({ sign: <Icon name="swords" />, say: "Ця битва вже в минулому" });
          return window.location.replace(hrefOf.battles);
        }
        setTrouble(troubleText(error));
      }
    },
    [enter],
  );
  // A link from a note leads straight to its battle.
  useEffect(() => {
    if (open && forged) void openBattle(open);
  }, [open, forged, openBattle]);

  const store = useMemo<ForgeStore>(
    () => ({
      list: givenOut(forged ?? []),
      async save(fighter) {
        const next = await server.saveFighter(fighter);
        setForged(next);
        return givenOut(next);
      },
      async drop(id) {
        const next = await server.retireFighter(id);
        setForged(next);
        return givenOut(next);
      },
    }),
    [forged],
  );
  const tryOut = async (fighter: OwnFighter) => {
    const scenario = tryOutScenario(fighter);
    const map = await loadMap(scenario.map);
    const all = roster(
      [fighter],
      (forged ?? []).map((f) => f.fighter),
    );
    const game = playedHere(map, scenario, all.context);
    setRunning({ map, scenario, roster: all, game });
  };

  // Whoever has no nation yet chooses it after the first battle.
  const [homeless, setHomeless] = useState(false);
  useEffect(() => {
    if (first)
      server.army().then(
        (army) => setHomeless(army.nation === null),
        () => undefined,
      );
  }, [first]);
  if (first && forged) {
    return (
      <FirstBattle
        known={known}
        street={server.street}
        next={homeless ? "Обрати сторону" : "До битв"}
        onGift={captainsGift}
        onLeave={() => {
          window.location.hash = homeless ? "#/battles/army" : "#/battles";
        }}
      />
    );
  }

  if (running) {
    const { outside, friendly, ...battle } = running;
    const leave = (to: string | null) => {
      setRunning(null);
      if (to) window.location.hash = to;
    };
    const inner = night || page === "castle";
    /** Whoever has watched a siege of their own castle has something to mend there. */
    const besieged = battle.game.online && battle.game.watching;
    /** Battles from the table follow one another: the next field after a victory, the same one after a defeat. */
    const at = scenarios.findIndex((s) => s.id === battle.scenario.id);
    const onward = (won: boolean) => ({
      text: won ? "Наступний бій" : "Ще раз",
      go: () => {
        wish.scenario = scenarios[(at + (won ? 1 : 0)) % scenarios.length]?.id ?? null;
        leave(hrefOf.battles);
      },
    });
    return (
      <FieldBattle
        key={battle.game.id}
        {...battle}
        next={friendly ? "У двір" : inner || besieged ? "До замку" : outside ? "На мапу" : "До битв"}
        {...(battle.game.online && !inner && !outside && at >= 0
          ? { onward, onMap: () => leave(hrefOf.map) }
          : undefined)}
        onLeave={() => {
          const yard = battle.game.result?.duel?.castle;
          if (yard) return leave(`${hrefOf.castle}/guest/${yard}`);
          if (besieged && battle.game.phase === "over") return leave(hrefOf.castle);
          leave(outside ? hrefOf.map : battle.game.online ? hrefOf.battles : null);
        }}
      />
    );
  }

  /** A place of its own: the way out leads back, not to the menu. */
  const place = Boolean(lair || castle || duel || sight || night);
  return (
    <div className="fb fb-hall">
      <HallHead
        page={page}
        admin={admin}
        heading="h1"
        title={place ? null : undefined}
        noMenu={place}
        wallet={<Wallet balances={balances} />}
        onPage={(to) => {
          window.location.hash = hrefOf[to];
        }}
        onMap={() => {
          window.location.hash = hrefOf.map;
        }}
        // Whoever came here from a place on the map goes back to it.
        onLeave={
          place
            ? () => {
                window.location.hash = night ? "#/battles/fort" : duel ? `${hrefOf.castle}/guest/${duel}` : hrefOf.map;
              }
            : undefined
        }
      />
      {trouble && <Alarm text={trouble} onRetry={load} />}
      {forged && page === "battles" && castle && <CastleSiege id={castle} known={known} onStarted={enter} />}
      {forged && page === "battles" && duel && <DuelPage id={duel} known={known} onStarted={enter} />}
      {forged && page === "battles" && sight && <GuardBattle id={sight} known={known} onStarted={enter} />}
      {forged && page === "castle" && (
        <OnlineCastle
          known={known}
          onDrill={({ map }, scenario) => {
            setRunning({ map, scenario, roster: known, game: playedHere(map, scenario, known.context) });
          }}
        />
      )}
      {forged && night && (
        <NightPage
          known={known}
          onReplay={({ map, scenario, seed }) => {
            const game = new WatchedFieldGame(map, scenario, known.context, seed);
            setRunning({ map, scenario, roster: known, game });
          }}
        />
      )}
      {forged && page === "battles" && !place && <OnlineBattles known={known} onOpen={openBattle} onStarted={enter} />}
      {forged && page === "battles" && lair && <LairBattle id={lair} known={known} onStarted={enter} />}
      {forged && page === "army" && <OnlineArmy known={known} from={from} tab={tab} />}
      {forged && page === "forge" && admin && (
        <div className="fb-hall-forge">
          <Forge store={store} onTry={(f) => tryOut(f).catch(() => setTrouble("Поле не завантажилось."))} />
        </div>
      )}
    </div>
  );
}
