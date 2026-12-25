import type { StyleSpecification } from "maplibre-gl";
import plain from "../../../../assets/map/style.json";

/** Colours of the city as the game shows it: an hour after the rain, streets still pale and wet. */
export const tones = {
  ground: "#8b8769",
  town: "#94896d",
  works: "#857d69",
  grass: "#79804f",
  park: "#6c7747",
  wood: "#515e38",
  water: "#4f6d74",
  shore: "#3a5359",
  house: "#83765d",
  street: "#c9ba98",
  avenue: "#dcc99c",
  curb: "#6e6550",
  path: "#b3a27c",
  rail: "#4d463c",
  word: "#f6ecd4",
  edge: "#2a2a20",
};

/** Real metres at every zoom, never thinner than `least` pixels. */
const metres = (m: number, least: number) => [
  "interpolate",
  ["exponential", 2],
  ["zoom"],
  11,
  least,
  14,
  Math.max(least, m * 0.17),
  20,
  Math.max(least, m * 0.17) * 64,
];

const kinds = (...list: string[]) => ["in", ["get", "class"], ["literal", list]];
const name = ["coalesce", ["get", "name:uk"], ["get", "name"]];
const road = { source: "openmaptiles", "source-layer": "transportation", type: "line" } as const;
const round = { "line-cap": "round", "line-join": "round" };
const minor = kinds("minor", "service", "tertiary");
const major = kinds("primary", "secondary", "trunk", "motorway");

/**
 * The same map data in the game's clothes. Sources and fonts stay from assets/map/style.json,
 * so the attribution and the tile server are set in one place.
 */
export function dressed(): StyleSpecification {
  const t = tones;
  const land = (id: string, layer: string, filter: unknown, color: string, opacity = 1, pattern?: string) => ({
    id,
    type: "fill",
    source: "openmaptiles",
    "source-layer": layer,
    ...(filter ? { filter } : {}),
    paint: {
      "fill-color": color,
      "fill-opacity": opacity,
      "fill-antialias": false,
      ...(pattern ? { "fill-pattern": pattern } : {}),
    },
  });
  /** The plain colour first, the painted land over it as soon as it is ready. */
  const painted = (id: string, layer: string, filter: unknown, color: string, opacity: number, pattern: string) => [
    land(id, layer, filter, color, opacity),
    land(`${id}-painted`, layer, filter, color, opacity, pattern),
  ];
  return {
    ...(plain as unknown as StyleSpecification),
    layers: [
      { id: "background", type: "background", paint: { "background-color": t.ground } },
      { id: "background-painted", type: "background", paint: { "background-pattern": "land|ground" } },
      ...painted("town", "landuse", kinds("residential", "commercial", "retail"), t.town, 0.8, "land|town"),
      land("landuse-industrial", "landuse", kinds("industrial", "railway"), t.works, 0.9),
      ...painted("landcover-grass", "landcover", kinds("grass", "farmland"), t.grass, 0.9, "land|grass"),
      ...painted("park", "park", null, t.park, 0.8, "land|park"),
      ...painted("landcover-wood", "landcover", ["==", ["get", "class"], "wood"], t.wood, 0.95, "land|wood"),
      ...painted("water", "water", null, t.water, 1, "land|water"),
      {
        id: "shore",
        type: "line",
        source: "openmaptiles",
        "source-layer": "water",
        paint: { "line-color": t.shore, "line-width": metres(3, 1), "line-opacity": 0.7 },
      },
      {
        id: "waterway",
        type: "line",
        source: "openmaptiles",
        "source-layer": "waterway",
        paint: { "line-color": t.water, "line-width": metres(5, 1) },
      },
      {
        id: "road-path",
        ...road,
        filter: kinds("path", "track"),
        minzoom: 14,
        layout: round,
        paint: { "line-color": t.path, "line-width": metres(2, 0.6), "line-opacity": 0.8 },
      },
      {
        id: "road-curb",
        ...road,
        filter: ["any", minor, major],
        minzoom: 13,
        layout: round,
        paint: { "line-color": t.curb, "line-width": ["interpolate", ["exponential", 2], ["zoom"], 13, 2, 20, 118] },
      },
      {
        id: "road-minor",
        ...road,
        filter: minor,
        layout: round,
        paint: { "line-color": t.street, "line-width": metres(6.5, 0.6) },
      },
      {
        id: "road-major",
        ...road,
        filter: major,
        layout: round,
        paint: { "line-color": t.avenue, "line-width": metres(10, 1.2) },
      },
      {
        id: "rail",
        ...road,
        filter: ["==", ["get", "class"], "rail"],
        paint: { "line-color": t.rail, "line-width": metres(1.8, 0.8), "line-opacity": 0.7 },
      },
      {
        ...land("building", "building", null, t.house),
        minzoom: 13.5,
      },
      {
        id: "road-label",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "transportation_name",
        minzoom: 15,
        layout: {
          "text-field": name,
          "text-font": ["Noto Sans Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 15, 11.5, 17, 15],
          "text-letter-spacing": 0.03,
          "text-max-angle": 70,
          "text-padding": 0,
          "symbol-placement": "line",
          "symbol-spacing": 220,
          // Along the street, but upright: a name lying on the ground is half as high.
          "text-pitch-alignment": "viewport",
        },
        paint: { "text-color": t.word, "text-halo-color": t.edge, "text-halo-width": 1.7 },
      },
      {
        id: "place-label",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        maxzoom: 15,
        layout: {
          "text-field": name,
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 6, 11, 14, 17],
        },
        paint: { "text-color": t.word, "text-halo-color": t.edge, "text-halo-width": 1.6 },
      },
    ] as unknown as StyleSpecification["layers"],
  };
}
