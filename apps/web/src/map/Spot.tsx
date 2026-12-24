import { type LatLng, type OutpostSite, type OutpostView, objectResource } from "@atlas/shared";
import { type ReactNode, useEffect, useRef, useState } from "react";
import chestRules from "../../../../content/world/chests.json";
import objectsJson from "../../../../content/world/objects.json";
import outpostRules from "../../../../content/world/outposts.json";
import { plural } from "../battle3d/band";
import { Icon } from "../battle3d/icons";
import { placeOf } from "../ui/art";
import { Price } from "../ui/Resource";
import { clock, far } from "../ui/words";
import { type Around, besideCell } from "./around";
import { PlaceSign } from "./PlaceSign";
import { placeColor, placeName } from "./places";
import "./spot.css";

interface Props {
  item: Around;
  position: LatLng;
  outposts: readonly OutpostView[];
  site: OutpostSite | null;
  busy: boolean;
  onPlace: () => void;
  onCollect: (id: string) => void;
  onRemove: (id: string) => void;
  onOpen: (id: string) => void;
  onClose: () => void;
}

const kinds = new Map(objectsJson.objects.map((o) => [o.id, o]));
const roman = (level: number) => "I".repeat(Math.min(3, level));
/** By the day: half a crystal an hour says nothing, twelve a day do. */
const perDay = (rates: OutpostSite["rates"]) =>
  Object.fromEntries(Object.entries(rates).map(([id, n]) => [id, Math.round((n ?? 0) * 24)]));

/** Who feeds an outpost, by their pictures. */
function Sources({ of }: { of: OutpostSite["objects"] }) {
  const giving = of.filter((o) => kinds.get(o.kind)?.resource);
  if (giving.length === 0) return <p>Поруч нічого, що дає ресурси.</p>;
  const alike = new Map<string, { kind: string; name: string; n: number }>();
  for (const { kind, level } of giving) {
    const name = `${placeName(kind)} ${roman(level)}`;
    alike.set(name, { kind, name, n: (alike.get(name)?.n ?? 0) + 1 });
  }
  return (
    <ul className="sp-from" aria-label="Звідки збирає">
      {[...alike.values()].map(({ kind, name, n }) => {
        const picture = placeOf(kind);
        return (
          <li key={name}>
            {picture ? <img src={picture} alt="" /> : <PlaceSign kind={kind} />}
            <small>
              {name}
              {n > 1 && ` × ${n}`}
            </small>
          </li>
        );
      })}
    </ul>
  );
}

/** The panel of a place on the map: what it gives and what can be done here. */
export function Spot(p: Props) {
  const { item } = p;
  const kind = item.spot?.object ?? "outpost";
  const picture = placeOf(kind);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => e.key === "Escape" && p.onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [p.onClose]);
  return (
    <section className="fb-panel sp" aria-label={item.title}>
      {picture ? (
        <img className="sp-art" src={picture} alt="" />
      ) : (
        <span className="sp-art" style={{ background: placeColor(kind) }}>
          <PlaceSign kind={kind} />
        </span>
      )}
      <header>
        <h2>
          {item.title} {item.kind === "place" || item.kind === "chest" ? item.mark : ""}
        </h2>
        {item.kind !== "site" && <small>{far(item.metres)}</small>}
      </header>
      <button type="button" className="fb-round sp-off" aria-label="Закрити" ref={close} onClick={p.onClose}>
        <Icon name="close" size={16} />
      </button>
      <div className="sp-body">{bodyOf(p)}</div>
    </section>
  );
}

function bodyOf(p: Props): ReactNode {
  const { item } = p;
  if (item.kind === "site" && p.site) return <NewOutpost site={p.site} busy={p.busy} onPlace={p.onPlace} />;
  if (item.kind === "outpost") {
    const own = p.outposts.find((o) => o.id === item.spot?.id);
    return own ? <Outpost {...p} own={own} /> : <p>Цього аванпосту вже немає.</p>;
  }
  if (item.kind === "chest") {
    const near = besideCell(p.position, item.at, chestRules.presence.maxCellSteps);
    return (
      <>
        <p>Дістається тому, хто дійшов перший. Завтра з'являться нові.</p>
        <button
          type="button"
          className="fb-main"
          disabled={p.busy || !near}
          onClick={() => item.spot && p.onOpen(item.spot.id)}
        >
          {near ? "Відкрити" : `Підійди ближче, ${far(item.metres)}`}
        </button>
      </>
    );
  }
  return <Place item={item} />;
}

function Place({ item }: { item: Around }) {
  const kind = kinds.get(item.spot?.object ?? "");
  const resource = kind && item.spot ? objectResource(item.spot.id, kind.resource) : null;
  return (
    <>
      {kind && resource && (
        <p className="sp-rate">
          За добу: <Price of={perDay({ [resource]: kind.ratePerHour * (item.spot?.level ?? 1) })} />
        </p>
      )}
      <p>
        Збирає не гравець, а аванпост. Постав його не далі як за {outpostRules.collectRadiusMeters} м звідси й
        повертайся по ресурси.
      </p>
    </>
  );
}

function NewOutpost({ site, busy, onPlace }: { site: OutpostSite; busy: boolean; onPlace: () => void }) {
  return (
    <>
      <p className="sp-rate">
        За добу: <Price of={perDay(site.rates)} />
      </p>
      <Sources of={site.objects} />
      <p>
        Аванпостів: {site.count} з {site.limit}. Щодня лісопилки й рудні переходять на інші місця.
      </p>
      {site.problem ? (
        <p role="status">{site.problem}</p>
      ) : (
        <button type="button" className="fb-main" disabled={busy} onClick={onPlace}>
          Поставити {site.cost ? <Price of={site.cost} /> : "безплатно"}
        </button>
      )}
    </>
  );
}

function Outpost(p: Props & { own: OutpostView }) {
  const { own } = p;
  const [sure, setSure] = useState(false);
  const near = besideCell(p.position, own, outpostRules.presence.collectMaxCellSteps);
  const ready = Object.values(own.ready).some((n) => n > 0);
  const full = own.fullAt !== null && Date.parse(own.fullAt) <= Date.now();
  return (
    <>
      <p className="sp-rate">
        Зібрано: {ready ? <Price of={own.ready} /> : "поки нічого"}
        {Object.keys(own.rates).length > 0 && (
          <span>
            {" "}
            За добу: <Price of={perDay(own.rates)} />
          </span>
        )}
      </p>
      <Sources of={own.objects} />
      {own.fullAt && <p>{full ? "Комора повна: більше не влізе." : `Комора заповниться ${whenIs(own.fullAt)}.`}</p>}
      <footer>
        <button
          type="button"
          className="fb-main"
          disabled={p.busy || !near || !ready}
          onClick={() => p.onCollect(own.id)}
        >
          {near ? "Забрати" : `Підійди ближче, ${far(p.item.metres)}`}
        </button>
        <button
          type="button"
          className="fb-quiet"
          disabled={p.busy}
          onClick={() => (sure ? p.onRemove(own.id) : setSure(true))}
        >
          {sure ? "Точно розібрати? Зібране пропаде" : "Розібрати"}
        </button>
      </footer>
    </>
  );
}

function whenIs(iso: string): string {
  const days = Math.floor((Date.parse(iso) - Date.now()) / 86_400_000);
  if (days >= 1) return `за ${days} ${plural(days, "день", "дні", "днів")}`;
  const today = new Date(iso).getDate() === new Date().getDate();
  return `${today ? "" : "завтра "}о ${clock(iso)}`;
}
