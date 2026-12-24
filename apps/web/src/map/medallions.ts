import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { anyPortraitOf, buildingOf } from "../battle3d/portraits";
import type { Around } from "./around";

/** Marks on the map drawn from the same paintings as the cards: a face in a ring says more than a dot. */

const SIZE = 104;
const RATIO = 2;
const SOURCE = "around";

const ringOf = (a: Around): string => {
  if (a.kind === "lair") return "#c2452d";
  if (a.kind === "castle") return a.mine ? "#8fd3e8" : "#f1ead9";
  return a.open ? "#f0d28c" : "#a9b5b3";
};
const nameOf = (a: Around): string =>
  [a.kind, "card" in a.picture ? a.picture.card : a.picture.building, a.mark, ringOf(a)].join("|");

async function draw(a: Around): Promise<ImageData | null> {
  const url = "card" in a.picture ? anyPortraitOf(a.picture.card) : buildingOf(a.picture.building);
  if (!url) return null;
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const c = canvas.getContext("2d");
  if (!c) return null;
  const [mid, r] = [SIZE / 2, 38];
  const shape = () => {
    c.beginPath();
    if (a.kind === "castle") c.roundRect(mid - r, mid - r, r * 2, r * 2, 16);
    else c.arc(mid, mid, r, 0, Math.PI * 2);
  };
  c.save();
  c.shadowColor = "rgb(0 0 0 / 55%)";
  c.shadowBlur = 9;
  c.shadowOffsetY = 4;
  shape();
  c.fillStyle = "#15252a";
  c.fill();
  c.restore();
  c.save();
  shape();
  c.clip();
  // Faces sit in the upper part of a card, a building fills its picture.
  const side = a.kind === "castle" ? img.naturalHeight * 0.92 : img.naturalWidth * 0.86;
  c.drawImage(
    img,
    (img.naturalWidth - side) / 2,
    a.kind === "castle" ? img.naturalHeight * 0.05 : img.naturalHeight * 0.03,
    side,
    side,
    mid - r,
    mid - r,
    r * 2,
    r * 2,
  );
  c.restore();
  shape();
  c.lineWidth = 6;
  c.strokeStyle = "#101d21";
  c.stroke();
  c.lineWidth = 4;
  c.strokeStyle = ringOf(a);
  c.stroke();
  if (a.mark) {
    c.font = "700 21px system-ui, sans-serif";
    const w = c.measureText(a.mark).width + 16;
    c.fillStyle = a.kind === "lair" ? "#a3261c" : "#101d21";
    c.beginPath();
    c.roundRect(mid - w / 2, mid + r - 15, w, 27, 13);
    c.fill();
    c.fillStyle = "#f7ecd6";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(a.mark, mid, mid + r - 1);
  }
  return c.getImageData(0, 0, SIZE, SIZE);
}

export function addMedallions(map: MapLibreMap, onPick: (key: string) => void): void {
  map.addSource(SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: SOURCE,
    type: "symbol",
    source: SOURCE,
    layout: {
      "icon-image": ["get", "icon"],
      "icon-allow-overlap": true,
      "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.6, 15, 1],
      "symbol-sort-key": ["get", "order"],
    },
  });
  map.on("click", SOURCE, (event) => {
    const key = event.features?.[0]?.properties.key as string | undefined;
    if (key) onPick(key);
  });
}

export async function setMedallions(map: MapLibreMap, list: readonly Around[]): Promise<void> {
  await Promise.all(
    [...new Map(list.map((a) => [nameOf(a), a])).values()]
      .filter((a) => !map.hasImage(nameOf(a)))
      .map(async (a) => {
        const data = await draw(a).catch(() => null);
        if (data && !map.hasImage(nameOf(a))) map.addImage(nameOf(a), data, { pixelRatio: RATIO });
      }),
  );
  (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: list.map((a, i) => ({
      type: "Feature",
      properties: { key: a.key, icon: nameOf(a), order: -i },
      geometry: { type: "Point", coordinates: [a.at.lng, a.at.lat] },
    })),
  });
}
