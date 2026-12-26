import { type FieldResult, type FieldSide, type FieldView, fightersOf, type Squad } from "@atlas/battle/field";
import {
  type PlayerNation,
  playerNationSchema,
  type ResourceId,
  resourceIds,
  sameGuard,
  stakeOf,
  troopWorth,
} from "@atlas/shared";
import { type ReactNode, useEffect, useState } from "react";
import { myName } from "../auth/session";
import { rematchTo } from "../castle/invite";
import { taken } from "../map/guards";
import { sound } from "../sound/player";
import { sceneOf, signOf } from "../ui/art";
import { Letter } from "../ui/Letter";
import { size as cardSize, type Postcard } from "../ui/postcard";
import { ResourceIcon } from "../ui/Resource";
import { many, word } from "../ui/words";
import { Details } from "./Details";
import { dwellings, type Roster, rules, stakes } from "./data";
import { Icon } from "./icons";
import { Named } from "./Named";
import { NewBeast, remember, unmet } from "./NewBeast";
import { time } from "./time";
import { bestOf, whyLost } from "./why";
import { nations, resourceNames } from "./words";
import "./battle3d.css";
import "./result.css";

/** A way from the finished battle. */
export interface Way {
  text: string;
  go: () => void;
}

export interface Gift {
  loot: FieldResult["loot"];
  say: string;
}

/** What a battle was: a painting, one plate with what was won and what it cost, and the way on. No scrolling. */
export function Result(p: {
  view: FieldView;
  side: FieldSide;
  roster: Roster;
  tickSeconds: number;
  spoils: FieldResult | null;
  /** What somebody gives for a battle that pays nothing by itself. */
  gift?: Gift | null;
  /** The garrison has fought by itself. */
  watching: boolean;
  /** A place everybody knows, and a photograph of the winners there. Fields around a player have neither. */
  place?: Landmark | undefined;
  /** The one thing to do now. */
  on: Way;
  /** Another way out, by a painted sign. */
  aside?: (Way & { sign: string }) | undefined;
}) {
  const { view, side, roster, spoils } = p;
  const [open, setOpen] = useState(false);
  const [letter, setLetter] = useState<Postcard | null>(null);
  /** The page of the journal is turned: the grimmest of the new beasts has it, the others get a line. The server may tell a moment later. */
  const [turned, setTurned] = useState(false);
  const might = (id: string) => (roster.troops[id] ? troopWorth(roster.troops[id], 1) : 0);
  const [beast] = turned ? [] : unmet(spoils?.firsts).sort((a, b) => might(b) - might(a));
  const won = view.winner === side;
  const draw = view.winner === "draw";
  const [what, advice] = won || draw ? [null, null] : whyLost(view, side, rules, p.watching);
  /** A friendly one is no grief: there is a fire and a return match. */
  const duel = spoils?.duel;
  const friendly = duel || spoils?.guard;
  const back = duel?.castle && !won && !draw;
  const next = duel && p.watching ? `Усі живі, то був герць.${back ? " Реванш чекає у дворі суперника." : ""}` : advice;
  const bays = baysOf(p);
  const gift = p.gift && sum(p.gift.loot) > 0 ? p.gift : null;
  const feats: Feat[] = spoils ? featsOf(spoils, roster, p.watching) : gift ? [{ say: gift.say, sign: "gift" }] : [];
  const rich = won && sum(spoils?.loot ?? gift?.loot ?? {}) > 0;
  useEffect(() => {
    if (!rich) return;
    const t = setTimeout(() => sound.play("coins"), 500);
    return () => clearTimeout(t);
  }, [rich]);
  return (
    <div className={`fb-result ${won ? "won" : draw ? "" : "lost"}`}>
      <img
        className="fb-result-art"
        src={sceneOf(won ? `victory-${nationOf(view, side, roster)}` : draw || friendly ? "camp" : "defeat") ?? ""}
        alt=""
      />
      <h2 className={`ui-cast ${won || draw ? "" : "steel"}`}>{draw ? "Нічия" : won ? "Перемога" : "Поразка"}</h2>
      <div className="fb-result-foot">
        {won && (
          <button
            type="button"
            className="fb-round fb-send"
            aria-label="Листівка для друзів"
            onClick={() => setLetter(cardOf(p))}
          >
            <Icon name="letter" size={26} />
          </button>
        )}
        {(what || draw) && (
          <div className="fb-why">
            <p>{what ?? "Обидва війська розійшлися."}</p>
            {next && <p>{next}</p>}
          </div>
        )}
        {spoils?.bands && <Named news={spoils.bands} known={roster} />}
        <button type="button" className="ui-panel fb-sum" onClick={() => setOpen(true)} aria-label="Як це було">
          <span className="fb-bays" data-count={bays.length}>
            {bays.map((b, i) => (
              <span key={b.about} className={b.tone} style={{ animationDelay: `${0.25 + i * 0.13}s` }}>
                {b.art}
                <Count of={b.count} sign={b.sign} text={b.text} />
                <small>{b.about}</small>
              </span>
            ))}
          </span>
          {feats.length > 0 && (
            <span className="fb-feats">
              {feats.map(({ say, sign }) => (
                <span key={say} className={sign ? "good" : undefined}>
                  {sign && <Icon name={sign} size={sign === "star" ? 13 : 22} />} {say}
                </span>
              ))}
            </span>
          )}
        </button>
        <div className="fb-result-buttons">
          {p.aside && (
            <button type="button" className="fb-quiet fb-aside" onClick={p.aside.go} aria-label={p.aside.text}>
              <img src={signOf(p.aside.sign) ?? ""} alt="" />
            </button>
          )}
          <button type="button" className="fb-main" onClick={p.on.go}>
            {back ? "На реванш" : p.on.text}
          </button>
        </div>
      </div>
      {open && <Details {...p} onClose={() => setOpen(false)} />}
      {letter && (
        <Letter
          card={letter}
          words={duel?.home ? rematchTo(duel.home, duel, window.location) : undefined}
          onClose={() => setLetter(null)}
        />
      )}
      {beast && (
        <NewBeast
          id={beast}
          known={roster}
          onClose={() => {
            remember(spoils?.firsts ?? []);
            setTurned(true);
          }}
        />
      )}
    </div>
  );
}

/** Whose joy is painted: the nation most of the squads belong to. */
function nationOf(view: FieldView, side: FieldSide, roster: Roster): PlayerNation {
  const count = new Map<PlayerNation, number>();
  for (const s of view.squads) {
    if (s.side !== side) continue;
    const nation = playerNationSchema.safeParse(roster.recipes[roster.troops[s.troop]?.model ?? ""]?.nation);
    // The one who leads weighs more than a hired squad.
    if (nation.success) count.set(nation.data, (count.get(nation.data) ?? 0) + (s.hero ? 1.5 : 1));
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "volnytsia";
}

/** Whether those over there are people of one of the nations, not beasts. */
function arePeople(view: FieldView, side: FieldSide, roster: Roster): boolean {
  const foes = view.squads.filter((s) => s.side !== side);
  const people = foes.filter(
    (s) => playerNationSchema.safeParse(roster.recipes[roster.troops[s.troop]?.model ?? ""]?.nation).success,
  );
  return people.length * 2 > foes.length;
}

/** Where a battle was, for a place that is no secret, and whose map it was built from. */
export interface Landmark {
  name: string;
  credit: string;
  photo: (width: number, height: number) => HTMLCanvasElement | null;
}

/**
 * What friends will see: whose joy it is, how many stood against how many, those who fought best. The place is named
 * and shown only when everybody knows it: then the winners stand there themselves, in place of a painting.
 */
function cardOf(p: {
  view: FieldView;
  side: FieldSide;
  roster: Roster;
  spoils: FieldResult | null;
  place?: Landmark | undefined;
}): Postcard {
  const { view, side, roster, spoils } = p;
  const best = bestOf(view, side);
  const own = view.squads.filter((s) => s.side === side);
  const foes = view.squads.filter((s) => s.side !== side);
  const down = fallen(own, roster);
  // A postcard for friends counts those who stand, not those who fell.
  const lost = spoils ? sum(spoils.lost) : down;
  const [who, star, duel, guard] = [myName(), best[0], spoils?.duel, spoils?.guard];
  const photo = p.place?.photo(cardSize.width, cardSize.height);
  return {
    art: photo?.toDataURL("image/jpeg", 0.92) ?? sceneOf(`victory-${nationOf(view, side, roster)}`) ?? "",
    title: duel ? "Герць за нами" : guard?.after ? "Варту змінено" : "Перемога",
    lines: [
      ...(photo && p.place ? [`${p.place.name}.`] : []),
      `${who ? `${who}: ` : ""}${many(sent(own, roster), ["боєць", "бійці", "бійців"])} проти ${sent(foes, roster)}.`,
      duel
        ? `Рахунок: ${who ?? "ми"} ${duel.own}, ${duel.rival} ${duel.foe}.`
        : `${guard?.after ? `Тепер тут ${nations[guard.after.nation]}. ` : ""}${lost > 0 ? `Вистояло ${sent(own, roster) - down}` : "Усі живі"}.${star ? ` Відзнака бою: ${star.hero?.name ?? star.name}.` : ""}`,
    ],
    ...(photo && p.place ? { credit: p.place.credit } : {}),
    faces: photo ? [] : [...new Set(best.flatMap((s) => roster.portraits[s.troop] ?? []))].slice(0, 5),
  };
}

interface Bay {
  art: ReactNode;
  count: number;
  /** Said instead of the number. */
  text?: string;
  sign: "+" | "−" | "";
  about: string;
  tone?: "bad" | undefined;
}

const sum = (of: Partial<Record<string, number>>): number =>
  Object.values(of).reduce<number>((a, n) => a + (n ?? 0), 0);
const sign = (name: string) => <img src={signOf(name) ?? ""} alt="" />;

/** How many came to the field, and how many of them have fallen. */
const sent = (squads: readonly Squad[], roster: Roster): number =>
  squads.reduce((all, s) => {
    const troop = roster.troops[s.troop];
    return troop ? all + Math.round(s.maxHp / (troop.hp * 100)) : all;
  }, 0);
const fallen = (squads: readonly Squad[], roster: Roster): number =>
  squads.reduce(
    (all, s) => {
      const troop = roster.troops[s.troop];
      return troop && s.status !== "dead" ? all - fightersOf(s, troop) : all;
    },
    sent(squads, roster),
  );

/** Three things, or up to six after a rich battle: what was won, then what it cost. */
function baysOf(p: {
  view: FieldView;
  side: FieldSide;
  roster: Roster;
  tickSeconds: number;
  spoils: FieldResult | null;
  gift?: Gift | null;
}): Bay[] {
  const { view, side, roster, spoils } = p;
  const goods = (of: Partial<Record<ResourceId, number>>, way: "+" | "−"): Bay[] =>
    resourceIds
      .filter((id) => (of[id] ?? 0) > 0)
      .map((id) => ({
        art: <ResourceIcon id={id} />,
        count: of[id] ?? 0,
        sign: way,
        about: resourceNames[id],
        tone: way === "−" ? "bad" : undefined,
      }));
  const fell = (own: boolean) =>
    fallen(
      view.squads.filter((s) => (s.side === side) === own),
      roster,
    );
  // A skull stands only over beasts: people get up again, friends all the more.
  const beaten = fell(false);
  const foes: Bay = {
    ...{ count: beaten, sign: "" },
    ...(spoils?.duel || spoils?.guard || arePeople(view, side, roster)
      ? { art: sign("nav-battles"), about: "подолано" }
      : { art: sign("skull"), about: word(beaten, ["ворог", "вороги", "ворогів"]) }),
  };
  const long: Bay = { art: sign("time"), count: 0, text: time(view.tick * p.tickSeconds), sign: "", about: "бій" };
  // Nothing was at stake: how many were beaten, how many of the own still stand, and how long it took.
  if (!spoils) {
    const all = sent(
      view.squads.filter((s) => s.side === side),
      roster,
    );
    const cost: Bay = { art: sign("loss"), count: all - fell(true), sign: "", about: "на ногах" };
    return p.gift && sum(p.gift.loot) > 0 ? [...goods(p.gift.loot, "+"), foes, cost] : [foes, cost, long];
  }
  const joined = Object.entries(spoils.joined).sort((a, b) => b[1] - a[1]);
  const [friend] = joined;
  const face = friend && roster.portraits[friend[0]];
  const lost = sum(spoils.lost);
  const won: Bay[] = goods(spoils.loot, "+");
  if (friend)
    won.push({
      art: face ? <img className="fb-bay-face" src={face} alt="" /> : sign("role-support"),
      count: sum(spoils.joined),
      sign: "+",
      about: "пристали",
    });
  const bays: Bay[] = [
    ...won.slice(0, 5),
    ...goods(spoils.taken ?? {}, "−").slice(0, 2),
    lost > 0
      ? { art: sign("loss"), count: lost, sign: "−", about: "втрачено", tone: "bad" }
      : { art: sign("loss"), count: 0, text: "0", sign: "", about: "усі живі" },
  ];
  // A poor battle has its count too.
  return bays.length === 1 ? [foes, ...bays, long] : bays.length === 2 ? [foes, ...bays] : bays;
}

interface Feat {
  say: string;
  /** Nothing to be proud of goes without a sign. */
  sign?: string;
}

/** Who stands at a sight of the city after a battle for it. */
function turnOf({ before, after }: NonNullable<FieldResult["guard"]>): string {
  if (!after) return "Варту знято: місце вільне";
  if (after.nation !== before?.nation) return `Варту змінено: тепер тут ${nations[after.nation]}`;
  return taken({ before, after }) ? `Варта міцніє: сила ${after.strength}` : `Варта ослабла: сила ${after.strength}`;
}

/** What is remembered from this battle, a line each. */
function featsOf(spoils: FieldResult, roster: Roster, watching = false): Feat[] {
  const { leader, firsts, card, golden, stake, duel, guard } = spoils;
  const bold = sum(spoils.bold ?? {});
  const star = (say: string): Feat => ({ say, sign: "star" });
  const good = [
    ...(duel ? [{ say: `Герці: ти ${duel.own}, ${duel.rival} ${duel.foe}`, sign: "flag" }] : []),
    ...(guard && !sameGuard(guard.before, guard.after) ? [{ say: turnOf(guard), sign: "flag" }] : []),
    ...(firsts?.length
      ? [star(`Уперше здолано: ${firsts.map((id) => roster.troops[id]?.name ?? id).join(", ")}`)]
      : []),
    ...(card
      ? [star(`${golden ? "Золота картка" : "Відкрито"}: ${dwellings.find((d) => d.id === card)?.name ?? card}`)]
      : []),
    ...(leader?.grown ? [star(`${leader.name}: рівень ${leader.grown.level}`)] : []),
    ...(bold > 0 ? [star("Надбавка за сміливість")] : []),
    ...(stake ? [{ say: `${stakeOf({ stakes }, stake).name} здолані: здобич більша`, sign: `stake-${stake}` }] : []),
  ];
  const other = [
    // Whoever has called somebody out wants to know whether the other one will ever hear of it.
    ...(duel && !watching ? [`${duel.rival} побачить рахунок у своєму дворі`] : []),
    ...(guard && sameGuard(guard.before, guard.after) ? ["Варта вистояла. Виб'єш третину, і вона ослабне"] : []),
    ...(leader?.out ? [`${leader.name}: рани, 6 годин спокою`] : []),
    ...(spoils.unpaid ? ["Здобич цього дня вже вся твоя"] : []),
  ];
  return [...good, ...other.map((say) => ({ say }))].slice(0, 3);
}

/** Numbers run up while one looks at them. */
function Count({ of, sign, text }: { of: number; sign: string; text?: string | undefined }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setShown(of);
    const start = performance.now() + 350;
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 800));
      setShown(Math.round(of * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [of]);
  return (
    <b>
      {text ?? (
        <>
          {of > 0 && sign}
          {shown.toLocaleString("uk-UA")}
        </>
      )}
    </b>
  );
}
