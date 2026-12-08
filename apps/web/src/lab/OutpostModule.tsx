import { type Amounts, type LatLng, type OutpostView, offsetMeters, type ResourceId } from "@atlas/shared";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { useCallback, useEffect, useState } from "react";
import outpostsJson from "../../../../content/world/outposts.json";
import { ApiError, api } from "../api";
import { useSession } from "../auth/session";
import { WalletBar } from "../economy/WalletBar";
import { refreshWallet, resources } from "../economy/wallet";
import { getPosition, type PlayerPosition, subscribePosition } from "../location/store";
import { GameMap } from "../map/GameMap";
import { addObjectsLayer, setObjects } from "../map/objects-layer";

const vaduz: LatLng = { lat: 47.1393, lng: 9.5228 };
const resourceName = (id: string) => resources.find((r) => r.id === id)?.name ?? id;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

type Data = Parameters<GeoJSONSource["setData"]>[0];

function circle(center: LatLng, radius: number): number[][] {
  return Array.from({ length: 65 }, (_, i) => {
    const p = offsetMeters(center, radius, (i * 360) / 64);
    return [p.lng, p.lat];
  });
}

function AmountsLine({ amounts, caps }: { amounts: Amounts; caps?: Amounts }) {
  const entries = Object.entries(amounts) as Array<[ResourceId, number]>;
  if (entries.length === 0) return <span className="muted">нічого</span>;
  return (
    <>
      {entries.map(([resource, amount], i) => (
        <span key={resource}>
          {i > 0 && ", "}
          {resourceName(resource)} {fmt(amount)}
          {caps?.[resource] !== undefined && <span className="muted"> / {caps[resource]}</span>}
        </span>
      ))}
    </>
  );
}

export function OutpostModule() {
  const session = useSession();
  const loggedIn = session.state.status === "player";
  const [position, setPosition] = useState<PlayerPosition | null>(getPosition());
  const [outposts, setOutposts] = useState<OutpostView[]>([]);
  const [clock, setClock] = useState<{ now: string; offsetHours: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  useEffect(() => subscribePosition(setPosition), []);

  const here = position ?? vaduz;

  const load = useCallback(async () => {
    const [list, time] = await Promise.all([
      api<{ outposts: OutpostView[] }>("/outposts"),
      api<{ now: string; offsetHours: number }>("/dev/clock"),
    ]);
    setOutposts(list.outposts);
    setClock(time);
  }, []);

  // The server trusts only positions it has been told about; report the simulated one.
  useEffect(() => {
    if (!loggedIn) return;
    api("/location", {
      method: "POST",
      body: { lat: here.lat, lng: here.lng, source: position?.source ?? "simulator" },
    })
      .then(load)
      .catch((e: Error) => setMessage(`Сервер: ${e.message}`));
  }, [loggedIn, here.lat, here.lng, position?.source, load]);

  const run = async (action: () => Promise<unknown>, done?: string) => {
    setMessage(null);
    try {
      await action();
      if (done) setMessage(done);
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : String(error));
    }
    await load().catch(() => undefined);
    await refreshWallet();
  };

  const place = () => run(() => api("/outposts", { method: "POST", body: here }), "Аванпост поставлено.");
  const collect = (id: string) =>
    run(async () => {
      const result = await api<{ collected: Amounts }>(`/outposts/${id}/collect`, { method: "POST" });
      const parts = Object.entries(result.collected).map(([r, v]) => `${resourceName(r)} ${v}`);
      setMessage(parts.length ? `Зібрано: ${parts.join(", ")}.` : "Поки нічого збирати.");
    });
  const shiftClock = (hours: number) =>
    run(() => api("/dev/clock", { method: "POST", body: { offsetHours: Math.max(0, hours) } }));

  const onReady = useCallback((instance: MapLibreMap) => {
    instance.addSource("op-radius", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    instance.addLayer({
      id: "op-radius",
      type: "fill",
      source: "op-radius",
      paint: { "fill-color": "#a3261c", "fill-opacity": 0.08, "fill-outline-color": "#a3261c" },
    });
    addObjectsLayer(instance);
    instance.addSource("op-points", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    instance.addLayer({
      id: "op-points",
      type: "circle",
      source: "op-points",
      paint: {
        "circle-radius": 9,
        "circle-color": "#a3261c",
        "circle-stroke-color": "#fbf6e8",
        "circle-stroke-width": 3,
      },
    });
    setMap(instance);
  }, []);

  useEffect(() => {
    if (!map) return;
    const areas: Data = {
      type: "FeatureCollection",
      features: outposts.map((o) => ({
        type: "Feature",
        properties: {},
        geometry: { type: "Polygon", coordinates: [circle(o, outpostsJson.collectRadiusMeters)] },
      })),
    };
    const points: Data = {
      type: "FeatureCollection",
      features: outposts.map((o) => ({
        type: "Feature",
        properties: {},
        geometry: { type: "Point", coordinates: [o.lng, o.lat] },
      })),
    };
    (map.getSource("op-radius") as GeoJSONSource | undefined)?.setData(areas);
    (map.getSource("op-points") as GeoJSONSource | undefined)?.setData(points);
    setObjects(
      map,
      outposts.flatMap((o) => o.objects),
    );
  }, [map, outposts]);

  if (!loggedIn) {
    return (
      <div>
        <p className="muted">Аванпост належить гравцеві. Увійди як тестовий гравець.</p>
        {message && <p className="error">{message}</p>}
        <button
          type="button"
          onClick={() =>
            api("/auth/dev-login", { method: "POST" })
              .then(() => session.refresh())
              .catch((e: Error) => setMessage(`Не вдалося увійти: ${e.message}. Запусти pnpm dev.`))
          }
        >
          Увійти як тестовий гравець
        </button>
      </div>
    );
  }

  return (
    <div>
      <p className="muted">
        Аванпост ставиться там, де ти стоїш (позиція із <a href="#/lab/location">симулятора</a>; без неї — Вадуц), і
        збирає з об'єктів у радіусі {outpostsJson.collectRadiusMeters} м у сховище зі стелею. Нічого не тікає у фоні:
        запас рахується з часу останнього збору. Перемотай час і подивись, як росте й упирається в стелю. Збирати треба
        поруч.
      </p>
      <WalletBar />
      <p>
        <button type="button" onClick={place}>
          Поставити аванпост тут
        </button>{" "}
        Час гри: <strong>{clock ? new Date(clock.now).toLocaleString("uk-UA") : "…"}</strong>
        {clock && clock.offsetHours > 0 && <span className="muted"> (+{fmt(clock.offsetHours)} год)</span>}{" "}
        {[1, 6, 24, 72].map((h) => (
          <button key={h} type="button" onClick={() => shiftClock((clock?.offsetHours ?? 0) + h)}>
            +{h < 24 ? `${h} год` : `${h / 24} д`}
          </button>
        ))}{" "}
        <button type="button" onClick={() => shiftClock(0)}>
          Справжній час
        </button>
      </p>
      {message && <p className="notice">{message}</p>}
      {outposts.map((outpost, index) => (
        <div key={outpost.id} className="outpost-card">
          <strong>Аванпост {index + 1}</strong> — об'єктів у радіусі: {outpost.objects.length}.{" "}
          <button type="button" onClick={() => collect(outpost.id)}>
            Зібрати
          </button>
          <div>
            Сховище: <AmountsLine amounts={outpost.stored} caps={outpost.caps} />
          </div>
          <div>
            За годину: <AmountsLine amounts={outpost.rates} />
            {outpost.fullAt && (
              <span className="muted"> · повне о {new Date(outpost.fullAt).toLocaleString("uk-UA")}</span>
            )}
          </div>
        </div>
      ))}
      <GameMap center={here} player={position} zoom={15} onReady={onReady} />
    </div>
  );
}
