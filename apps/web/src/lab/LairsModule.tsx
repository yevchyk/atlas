import type { Creature, LatLng } from "@atlas/shared";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useCallback, useEffect, useState } from "react";
import cogGunner from "../../../../content/creatures/cog-gunner.json";
import mossSentinel from "../../../../content/creatures/moss-sentinel.json";
import willowHealer from "../../../../content/creatures/willow-healer.json";
import terrainJson from "../../../../content/world/terrain.json";
import { api } from "../api";
import { getPosition, type PlayerPosition, subscribePosition } from "../location/store";
import { GameMap } from "../map/GameMap";
import { addObjectsLayer, setObjects } from "../map/objects-layer";

const creatures = [mossSentinel, willowHealer, cogGunner] as Creature[];
const creatureName = (id: string) => creatures.find((c) => c.id === id)?.name ?? id;
const schaan: LatLng = { lat: 47.1705, lng: 9.514 };
const terrainName = (id: string) => terrainJson.kinds.find((k) => k.id === id)?.name ?? id;

interface Lair {
  id: string;
  level: number;
  lat: number;
  lng: number;
  terrain: string;
  cleared: boolean;
  stacks: Array<{ creatureId: string; count: number; cap: number; row: string }>;
}

export function LairsModule() {
  const [position, setPosition] = useState<PlayerPosition | null>(getPosition());
  const [lairs, setLairs] = useState<Lair[]>([]);
  const [clock, setClock] = useState<{ now: string; offsetHours: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  useEffect(() => subscribePosition(setPosition), []);
  const center = position ?? schaan;

  const load = useCallback(async () => {
    setError(null);
    try {
      const [objects, time] = await Promise.all([
        api<{ objects: Array<{ id: string; kind: string }> }>(
          `/dev/world/objects?lat=${center.lat}&lng=${center.lng}&radius=1000`,
        ),
        api<{ now: string; offsetHours: number }>("/dev/clock"),
      ]);
      const ids = objects.objects.filter((o) => o.kind === "lair").map((o) => o.id);
      setLairs(await Promise.all(ids.map((id) => api<{ lair: Lair }>(`/world/lairs/${id}`).then((r) => r.lair))));
      setClock(time);
    } catch (e) {
      setError(`Сервер не відповів: ${(e as Error).message}. Запусти pnpm dev.`);
    }
  }, [center.lat, center.lng]);

  useEffect(() => {
    void load();
  }, [load]);

  const onReady = useCallback((instance: MapLibreMap) => {
    addObjectsLayer(instance);
    setMap(instance);
  }, []);

  useEffect(() => {
    if (map)
      setObjects(
        map,
        lairs.map((l) => ({ id: l.id, kind: "lair", level: l.level, lat: l.lat, lng: l.lng })),
      );
  }, [map, lairs]);

  const shift = async (hours: number) => {
    await api("/dev/clock", { method: "POST", body: { offsetHours: Math.max(0, hours) } });
    await load();
  };
  const clear = async (id: string) => {
    await api(`/dev/world/lairs/${id}/clear`, { method: "POST" });
    await load();
  };

  return (
    <div>
      <p className="muted">
        Лігва в радіусі 1 км (без позиції — Шаан). Склад визначає саме лігво й місцевість комірки, загони ростуть
        щогодини з початку періоду до стелі, поки лігво не зачистять. Зачищене зникає до кінця періоду. Перемотай час,
        щоб побачити ріст.
      </p>
      {error && <p className="error">{error}</p>}
      <p>
        Час гри: <strong>{clock ? new Date(clock.now).toLocaleString("uk-UA") : "…"}</strong>{" "}
        {[1, 6, 24].map((h) => (
          <button key={h} type="button" onClick={() => shift((clock?.offsetHours ?? 0) + h)}>
            +{h} год
          </button>
        ))}{" "}
        <button type="button" onClick={() => shift(0)}>
          Справжній час
        </button>
      </p>
      <ul>
        {lairs.map((lair) => (
          <li key={lair.id}>
            Лігво рівня {lair.level} ({terrainName(lair.terrain)}):{" "}
            {lair.stacks.map((s) => `${creatureName(s.creatureId)} ×${s.count}/${s.cap}`).join(", ")}{" "}
            <button type="button" onClick={() => clear(lair.id)}>
              Зачистити (розробка)
            </button>
          </li>
        ))}
        {lairs.length === 0 && !error && <li className="muted">Поруч лігв немає.</li>}
      </ul>
      <GameMap center={center} player={position} zoom={14} onReady={onReady} />
    </div>
  );
}
