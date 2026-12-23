import type { PublicCastleView } from "@atlas/shared";
import type { Map as MapLibreMap } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import { addCastlesLayer, setCastles } from "./castles-layer";
import { addObjectsLayer, objectCatalogue, objectColors, objectName, setObjects } from "./objects-layer";

/** Just enough of a MapLibre map to see what the layer helpers add and which data they set. */
function fakeMap() {
  const sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>();
  const layers: Array<{ id: string; type: string; source: string; minzoom?: number }> = [];
  const map = {
    addSource: vi.fn((id: string) => {
      if (sources.has(id)) throw new Error(`source ${id} already exists`);
      sources.set(id, { setData: vi.fn() });
    }),
    addLayer: vi.fn((layer: (typeof layers)[number]) => {
      if (!sources.has(layer.source)) throw new Error(`no source ${layer.source}`);
      layers.push(layer);
    }),
    getSource: (id: string) => sources.get(id),
  };
  // biome-ignore lint/suspicious/noExplicitAny: the helpers only call these three methods.
  const data = (id: string): any => sources.get(id)?.setData.mock.lastCall?.[0];
  return { map: map as unknown as MapLibreMap, sources, layers, data };
}

const castle = (over: Partial<PublicCastleView> = {}): PublicCastleView => ({
  id: "c1d9b6a4-0000-4000-8000-000000000001",
  ownerName: "Оксана",
  faction: "principality",
  lat: 50.4501,
  lng: 30.5234,
  distance: 412,
  mine: false,
  ...over,
});

describe("castles layer", () => {
  it("adds one source with markers and labels that appear only from zoom 13", () => {
    const { map, sources, layers } = fakeMap();
    addCastlesLayer(map);
    expect([...sources.keys()]).toEqual(["castles"]);
    expect(layers.map((l) => [l.id, l.type, l.source])).toEqual([
      ["castles-marks", "circle", "castles"],
      ["castles-labels", "symbol", "castles"],
    ]);
    expect(layers[1]?.minzoom).toBe(13);
  });

  it("puts each castle at its public point, lng first as GeoJSON wants", () => {
    const { map, data } = fakeMap();
    addCastlesLayer(map);
    setCastles(map, [castle(), castle({ id: "2", lat: -33.9, lng: 18.4, mine: true })]);
    expect(data("castles").type).toBe("FeatureCollection");
    expect(data("castles").features.map((f: { geometry: unknown }) => f.geometry)).toEqual([
      { type: "Point", coordinates: [30.5234, 50.4501] },
      { type: "Point", coordinates: [18.4, -33.9] },
    ]);
  });

  it("labels mine as «Мій замок» and others with the owner's name", () => {
    const { map, data } = fakeMap();
    addCastlesLayer(map);
    setCastles(map, [castle({ mine: true }), castle({ ownerName: "Тарас" })]);
    expect(data("castles").features.map((f: { properties: unknown }) => f.properties)).toEqual([
      { mine: true, label: "Мій замок" },
      { mine: false, label: "Замок · Тарас" },
    ]);
  });

  it("hands the map nothing about a castle beyond its point, whether it is mine and its label", () => {
    const { map, data } = fakeMap();
    addCastlesLayer(map);
    setCastles(map, [castle()]);
    const [feature] = data("castles").features;
    expect(Object.keys(feature).sort()).toEqual(["geometry", "properties", "type"]);
    expect(Object.keys(feature.properties).sort()).toEqual(["label", "mine"]);
    const text = JSON.stringify(data("castles"));
    expect(text).not.toContain(castle().id);
    expect(text).not.toContain("412");
  });

  it("clears the map when the list is empty and is harmless before the layer exists", () => {
    const { map, data } = fakeMap();
    expect(() => setCastles(map, [castle()])).not.toThrow();
    addCastlesLayer(map);
    setCastles(map, [castle()]);
    setCastles(map, []);
    expect(data("castles").features).toEqual([]);
  });

  it("keeps two maps' layers apart by source id", () => {
    const { map, sources, layers, data } = fakeMap();
    addCastlesLayer(map, "lab-castles");
    addCastlesLayer(map);
    setCastles(map, [castle()], "lab-castles");
    expect([...sources.keys()]).toEqual(["lab-castles", "castles"]);
    expect(layers.map((l) => l.id)).toContain("lab-castles-marks");
    expect(data("lab-castles").features).toHaveLength(1);
    expect(data("castles")).toBeUndefined();
  });
});

describe("world objects layer", () => {
  it("has a marker colour for every object kind in content", () => {
    const kinds = objectCatalogue.objects.map((o) => o.id);
    expect(kinds.length).toBeGreaterThan(0);
    expect(kinds.filter((kind) => !objectColors[kind])).toEqual([]);
    for (const colour of Object.values(objectColors)) expect(colour).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("gives every kind its own colour, so kinds can be told apart on the map", () => {
    const colours = Object.values(objectColors);
    expect(new Set(colours).size).toBe(colours.length);
  });

  it("names objects from content and falls back to the raw kind", () => {
    for (const object of objectCatalogue.objects) expect(objectName(object.id)).toBe(object.name);
    expect(objectName("not-a-kind")).toBe("not-a-kind");
  });

  it("adds circles sized by level and labels from zoom 15", () => {
    const { map, layers } = fakeMap();
    addObjectsLayer(map);
    expect(layers.map((l) => [l.id, l.type, l.source])).toEqual([
      ["world-objects-circles", "circle", "world-objects"],
      ["world-objects-labels", "symbol", "world-objects"],
    ]);
    expect(layers[1]?.minzoom).toBe(15);
  });

  it("sets each object with its colour, level and «name level» label at lng, lat", () => {
    const { map, data } = fakeMap();
    addObjectsLayer(map);
    const sawmill = objectCatalogue.objects.find((o) => o.id === "sawmill");
    setObjects(map, [
      { id: "a", kind: "sawmill", level: 2, lat: 50.1, lng: 30.2 },
      { id: "b", kind: "mystery", level: 1, lat: 0, lng: 0 },
    ]);
    expect(data("world-objects").features).toEqual([
      {
        type: "Feature",
        properties: { color: objectColors.sawmill, level: 2, label: `${sawmill?.name} 2` },
        geometry: { type: "Point", coordinates: [30.2, 50.1] },
      },
      {
        type: "Feature",
        properties: { color: "#555555", level: 1, label: "mystery 1" },
        geometry: { type: "Point", coordinates: [0, 0] },
      },
    ]);
  });

  it("is harmless before the layer exists and keeps custom sources apart", () => {
    const { map, data } = fakeMap();
    expect(() => setObjects(map, [{ id: "a", kind: "fair", level: 1, lat: 1, lng: 2 }])).not.toThrow();
    addObjectsLayer(map, "lab-objects");
    setObjects(map, [{ id: "a", kind: "fair", level: 1, lat: 1, lng: 2 }], "lab-objects");
    expect(data("lab-objects").features).toHaveLength(1);
    expect(data("world-objects")).toBeUndefined();
  });
});
