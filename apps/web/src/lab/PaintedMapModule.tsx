import type { PublicCastleView } from "@atlas/shared";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { addCastlesLayer, setCastles } from "../map/castles-layer";
import { GameMap } from "../map/GameMap";
import { addObjectsLayer, type MapObject, setObjects } from "../map/objects-layer";
import { paintedWorldOf, type TimeOfDay } from "../map/painted-world";

/** Old-town Lviv and Kyiv's Podil: dense centre, parks, river bank. */
const places = {
  lviv: { lat: 49.8419, lng: 24.0316 },
  podil: { lat: 50.464, lng: 30.5235 },
};

/** Fixture things a few hundred metres around a centre, so their plots and glow can be checked. */
function fixtures(center: { lat: number; lng: number }): { objects: MapObject[]; castles: PublicCastleView[] } {
  const at = (dx: number, dy: number) => ({
    lat: center.lat + dy / 111_320,
    lng: center.lng + dx / (111_320 * Math.cos((center.lat * Math.PI) / 180)),
  });
  const kinds = ["sawmill", "fair", "chest", "lair", "crystal-cave"];
  const spots: [number, number][] = [
    [-30, 90],
    [45, 40],
    [-40, -20],
    [30, -90],
    [-50, -120],
  ];
  return {
    objects: kinds.map((kind, i) => ({ id: `fx-${kind}`, kind, level: 2, ...at(...(spots[i] as [number, number])) })),
    castles: [
      { id: "fx-castle", ownerName: "Гість", faction: "volnytsia", distance: 120, mine: false, ...at(20, -40) },
    ],
  };
}

/** A stroll: a slow loop around the centre, so the traveller walks and leaves poppies. */
function strollPoint(center: { lat: number; lng: number }, step: number) {
  const a = step / 40;
  const r = 35;
  return {
    lat: center.lat + (Math.sin(a) * r * 0.7 - 10) / 111_320,
    lng: center.lng + (Math.cos(a) * r) / (111_320 * Math.cos((center.lat * Math.PI) / 180)),
  };
}

export function PaintedMapModule() {
  const [where, setWhere] = useState<keyof typeof places>("lviv");
  const [walking, setWalking] = useState(true);
  const [step, setStep] = useState(0);
  const mapRef = useRef<MapLibreMap | null>(null);
  const center = places[where];

  useEffect(() => {
    if (!walking) return;
    const timer = window.setInterval(() => setStep((s) => s + 1), 400);
    return () => window.clearInterval(timer);
  }, [walking]);

  const light = (phase: TimeOfDay | "auto") => {
    if (mapRef.current) paintedWorldOf(mapRef.current)?.setTimeOfDay(phase);
  };

  return (
    <div>
      <p className="muted">
        Мальована карта: справжні будинки, парки й береги з OpenStreetMap намальовані штампами Codex (
        <code>assets/map/stamps</code>). Об'єкти стоять на галявинах, гравець — мандрівник із маковим слідом.
      </p>
      <p>
        Місце:{" "}
        <button type="button" onClick={() => setWhere("lviv")}>
          Львів
        </button>{" "}
        <button type="button" onClick={() => setWhere("podil")}>
          Поділ
        </button>{" "}
        · Світло:{" "}
        <button type="button" onClick={() => light("day")}>
          День
        </button>{" "}
        <button type="button" onClick={() => light("dusk")}>
          Вечір
        </button>{" "}
        <button type="button" onClick={() => light("night")}>
          Ніч
        </button>{" "}
        <button type="button" onClick={() => light("auto")}>
          За годинником
        </button>{" "}
        ·{" "}
        <button type="button" onClick={() => setWalking((w) => !w)}>
          {walking ? "Стоп" : "Іти"}
        </button>
      </p>
      <GameMap
        key={where}
        center={center}
        zoom={17}
        height={640}
        player={strollPoint(center, step)}
        onReady={(map) => {
          mapRef.current = map;
          const { objects, castles } = fixtures(center);
          addObjectsLayer(map);
          addCastlesLayer(map);
          setObjects(map, objects);
          setCastles(map, castles);
        }}
      />
    </div>
  );
}
