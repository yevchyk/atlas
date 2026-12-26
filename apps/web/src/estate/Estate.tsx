import type { Balances, BlueprintOffer, EstateView } from "@atlas/shared";
import { type ReactNode, useState } from "react";
import type { Roster } from "../battle3d/data";
import { Facade } from "../castle/Facade";
import { HouseRows } from "../castle/HouseRows";
import { stands, type YardHouse } from "../castle/yard";
import { hrefOf } from "../ui/GameNav";
import { many } from "../ui/words";
import "../castle/ledger.css";
import "./estate.css";

const forms = ["місце", "місця", "місць"] as const;

/**
 * The houses that give fighters: how many places the castle has for them, who stands there, what can be built, whom of
 * the army one can give for a blueprint, and what lies in the archive.
 */
export function Estate(p: {
  houses: readonly YardHouse[];
  estate: EstateView;
  known: Roster;
  chosen: string | null;
  now: number;
  purse: Balances | null;
  busy?: boolean | undefined;
  doings: Parameters<typeof HouseRows>[0]["doings"];
  onChoose: (id: string | null) => void;
  /** A full squad stays in the house it will build. */
  onBlueprint: (troop: string) => void;
  /** The name of a house. */
  nameOf: (house: string) => string;
}) {
  const { houses, estate } = p;
  const rows = (list: readonly YardHouse[]) => (
    <HouseRows
      houses={list}
      chosen={p.chosen}
      known={p.known}
      now={p.now}
      purse={p.purse}
      busy={p.busy}
      doings={p.doings}
      onChoose={p.onChoose}
    />
  );
  const group = (title: string, list: readonly YardHouse[], about?: ReactNode) =>
    list.length > 0 && (
      <section className="es-group">
        <h2 className="es-line">
          <span>{title}</span>
        </h2>
        {about && <p className="fb-hint">{about}</p>}
        {rows(list)}
      </section>
    );
  return (
    <>
      <PlacesBar estate={estate} />
      {group("Стоять у замку", houses.filter(stands))}
      {group(
        "Можна збудувати",
        houses.filter((h) => h.level === 0),
      )}
      {estate.offers.length > 0 && (
        <section className="es-group">
          <h2 className="es-line">
            <span>Креслення з війська</span>
          </h2>
          <p className="fb-hint">Повний загін лишається у своїй будівлі назавжди, а ти отримуєш її креслення.</p>
          <ul className="yl-rows">
            {estate.offers.map((o) => (
              <Offer key={o.troop} {...p} of={o} />
            ))}
          </ul>
        </section>
      )}
      {group(
        "Архів",
        houses.filter((h) => h.archived),
        "Рівень і бійці збережені, та нові не приходять. Переставляти можна коли завгодно.",
      )}
    </>
  );
}

/** Places for houses: taken, free, and how to have more. */
function PlacesBar({ estate: { places, taken, next } }: { estate: EstateView }) {
  return (
    <section className="es-places" aria-label={`Місця для будівель: ${taken} з ${places}`}>
      <p>
        <b>
          Зайнято {taken} з {many(places, ["місця", "місць", "місць"])}
        </b>
        {next && (
          <a href={hrefOf.castle}>
            Ратуша {next.level} рівня: {many(next.places, forms)}
          </a>
        )}
      </p>
      <ol aria-hidden="true" style={{ gridTemplateColumns: `repeat(${Math.min(10, places)}, minmax(0, 1fr))` }}>
        {Array.from({ length: Math.max(places, taken) }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: places are all alike
          <li key={i} className={i < taken ? "on" : ""} />
        ))}
      </ol>
    </section>
  );
}

/** Some fighters of a kind whose house is not known yet: how many more are needed, and the key when there are enough. */
function Offer(
  p: Pick<Parameters<typeof Estate>[0], "known" | "busy" | "onBlueprint" | "nameOf"> & { of: BlueprintOffer },
) {
  const { of: o, known } = p;
  /** The question whether they really stay there. */
  const [sure, setSure] = useState(false);
  const enough = o.have >= o.need;
  const name = known.troops[o.troop]?.name ?? o.troop;
  return (
    <li className={enough ? "" : "unbuilt"}>
      <div className="yl-about">
        <span className="yl-art">
          <Facade house="" face={o.troop} known={known} />
        </span>
        <span className="yl-words">
          <b>{p.nameOf(o.dwelling)}</b>
          <small>
            {name}: {enough ? `підуть ${o.need} з ${o.have}` : `${o.have} з ${o.need}`}
          </small>
          {!enough && (
            <span className="fb-bar">
              <i style={{ width: `${(100 * o.have) / o.need}%` }} />
            </span>
          )}
        </span>
      </div>
      {enough &&
        (sure ? (
          <span className="es-sure">
            <button type="button" className="fb-main" disabled={p.busy} onClick={() => p.onBlueprint(o.troop)}>
              Назавжди
            </button>
            <button type="button" className="fb-quiet" onClick={() => setSure(false)}>
              Ні
            </button>
          </span>
        ) : (
          <button type="button" className="fb-main" disabled={p.busy} onClick={() => setSure(true)}>
            Віддати
          </button>
        ))}
    </li>
  );
}
