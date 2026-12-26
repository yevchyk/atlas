import type { PlayerNation } from "@atlas/shared";

/** Metres from the middle of the town: east, up, south. */
export type Point = readonly [number, number];
export type Spot = readonly [x: number, y: number, z: number];

/** How the camera looks at a place: from how far, from which side and how steeply. */
export interface Look {
  far: number;
  /** Radians; 0 looks from the south. */
  turn: number;
  lean: number;
}

export interface Plot {
  /** The place on the hill. */
  x: number;
  z: number;
  /** Where the front looks; 0 is south. */
  yaw: number;
  /** Metres around the middle that belong to the building. */
  reach: number;
  /** Metres above the ground where its label hangs, by level (0: an empty plot). */
  tall: readonly number[];
  look: Look;
}

export type PlotName =
  | "crown"
  | "west-yard"
  | "masons"
  | "camp"
  | "square"
  | "east-yard"
  | "kin-1"
  | "kin-2"
  | "kin-3"
  | "kin-4"
  | "guest";

/** The places of the town. The hill, the roads and the walls are drawn around them. */
export const plots: Record<PlotName, Plot> = {
  crown: { x: 0, z: -29, yaw: 0, reach: 14, tall: [4, 18, 24, 33, 34, 39], look: { far: 50, turn: 0.3, lean: 0.24 } },
  "west-yard": { x: -29, z: -9, yaw: 0.75, reach: 10, tall: [4, 9, 12, 14], look: { far: 34, turn: 0.95, lean: 0.34 } },
  masons: { x: -18, z: 9, yaw: 0.35, reach: 9, tall: [4, 7, 11, 13], look: { far: 34, turn: 0.5, lean: 0.4 } },
  camp: {
    x: -56,
    z: 27,
    yaw: 0.95,
    reach: 9.5,
    tall: [4, 7, 7, 10, 14, 14],
    look: { far: 40, turn: 0.95, lean: 0.42 },
  },
  square: { x: 5, z: 7, yaw: 0, reach: 11, tall: [4, 9, 9, 12], look: { far: 38, turn: -0.35, lean: 0.36 } },
  "east-yard": { x: 27, z: -13, yaw: -0.6, reach: 10, tall: [4, 8, 10], look: { far: 36, turn: 0.28, lean: 0.5 } },
  "kin-1": { x: -36, z: 38, yaw: 0.25, reach: 12, tall: [4, 9, 10, 14], look: { far: 42, turn: 0.2, lean: 0.62 } },
  "kin-2": { x: 41, z: 38, yaw: -0.35, reach: 12, tall: [4, 8, 11, 13], look: { far: 42, turn: -0.62, lean: 0.62 } },
  "kin-3": { x: 58, z: 0, yaw: -1.1, reach: 11, tall: [4, 8, 9, 12], look: { far: 36, turn: -1.15, lean: 0.36 } },
  "kin-4": { x: -58, z: 4, yaw: 1.2, reach: 12, tall: [4, 13, 17, 22], look: { far: 48, turn: 1.35, lean: 0.26 } },
  guest: { x: 49, z: -27, yaw: -0.5, reach: 9, tall: [4, 10, 12], look: { far: 38, turn: -0.3, lean: 0.5 } },
};

/** Buildings every castle can have, and the ones a nation or an old faction brings. */
export const plotOf: Record<string, PlotName> = {
  "town-hall": "crown",
  storage: "west-yard",
  market: "square",
  infirmary: "east-yard",
  masonry: "masons",
  barracks: "camp",
  kurin: "kin-1",
  "strilets-yard": "kin-2",
  "steppe-stable": "kin-3",
  "mavka-grove": "kin-4",
  hrydnytsia: "kin-1",
  "archer-gallery": "kin-2",
  "prince-stable": "kin-3",
  "falcon-tower": "kin-4",
  "stalker-den": "kin-1",
  "dog-yard": "kin-2",
  "grove-dwelling-1": "guest",
  "iron-workshop-1": "guest",
};

/**
 * The green under the market: a lawn with a path through the middle, where the things of the owner stand, and steps
 * up the cliff. Places go in pairs, from the steps to the gate.
 */
export const green = { x: -1, z: 36.6, half: [9.6, 9.4], reach: 2.3 } as const;
export const greenPlaces: readonly Point[] = [30.4, 36.9, 43.4].flatMap((z): Point[] => [
  [green.x - 6.2, z],
  [green.x + 6.2, z],
]);
/** How the eye looks at the green while the things are being placed. */
export const greenLook = { x: green.x, z: green.z - 1, ...({ far: 47, turn: 0, lean: 0.72 } satisfies Look) } as const;
/** Where the table with the presents of guests stands: by the way from the gate to the green. */
export const table = { x: -6.4, z: 49.2, yaw: 0.22 } as const;
/** The steps: across the middle, from the foot to the top. */
export const stairs = { x: green.x, foot: 27.9, top: 21, wide: 2.6 } as const;

/** The gate looks over the river. */
export const gate = { x: 14, z: 67, yaw: 0.07 } as const;
export const bridge = { from: [14.6, 70], to: [19, 128], wide: 6.4 } as const;

/** One look at the whole town: where the camera hangs when nothing is chosen. */
export const overview = { x: 0, z: 0, ...({ far: 146, turn: 0.32, lean: 0.33 } satisfies Look) } as const;
/** The same look on a phone held upright: steeper, the gate below and the hall above. */
export const standing = { x: 2, z: 13, ...({ far: 158, turn: 0.2, lean: 0.84 } satisfies Look) } as const;

/** A windmill on the hill behind the town: something turns there in any wind. */
export const mill = { x: 78, z: -112, yaw: -0.25 } as const;

export interface Road {
  /** East, south and height above the river. */
  line: ReadonlyArray<readonly [number, number, number]>;
  wide: number;
  paved: boolean;
}

export const heights = { water: 0, low: 9, middle: 15, crown: 20.5 } as const;

const { low, middle } = heights;
export const roads: readonly Road[] = [
  // From the bridge through the gate up to the market square.
  {
    line: [
      [22, 176, 5],
      [19, 128, 7],
      [14.6, 70, low],
      [13, 52, low],
      [18, 40, low],
      [27, 29, 10.6],
      [29, 18, 13],
      [21, 10, middle],
      [6, 10, middle],
    ],
    wide: 5,
    paved: true,
  },
  // The western yard, past the long house to the willow.
  {
    line: [
      [13, 52, low],
      [-4, 50, low],
      [-22, 47, low],
      [-38, 26, low],
      [-47, 12, low],
    ],
    wide: 3.4,
    paved: false,
  },
  // The eastern yard: shooters, horses, guests.
  {
    line: [
      [16, 46, low],
      [30, 49, low],
      [43, 27, low],
      [49, 12, low],
      [50, -4, low],
      [47, -16, low],
      [45, -23, low],
    ],
    wide: 3.4,
    paved: false,
  },
  // Over the green, from the western yard to the steps.
  {
    line: [
      [-1, 49.5, low],
      [-1.5, 43, low],
      [-0.5, 36.5, low],
      [-1, 28, low],
    ],
    wide: 1.8,
    paved: false,
  },
  // Across the middle terrace, from the storehouse to the infirmary.
  {
    line: [
      [-22, -4, middle],
      [-10, 1, middle],
      [6, -2, middle],
      [18, -6, middle],
    ],
    wide: 3.6,
    paved: true,
  },
];

/** The river goes round the hill on three sides, as it does in the old towns over a canyon. */
export const river: readonly Point[] = [
  [-360, -470],
  [-205, -290],
  [-128, -170],
  [-112, -80],
  [-114, 0],
  [-90, 66],
  [-44, 98],
  [10, 106],
  [62, 98],
  [104, 62],
  [118, -4],
  [120, -86],
  [146, -180],
  [230, -300],
  [380, -470],
];

/** Colours and habits of a nation: the same town hall is not the same in every land. */
export interface Style {
  cloth: string;
  cloth2: string;
  metal: string;
  wash: readonly string[];
  roof: "thatch" | "shingle" | "slate" | "rust";
  house: "khata" | "log" | "shed";
}

export const styles: Record<PlayerNation, Style> = {
  volnytsia: {
    cloth: "#8f2424",
    cloth2: "#d9c48f",
    metal: "#cda04a",
    wash: ["#f2e8d2", "#ece0c4", "#dfe3de", "#efe0c8"],
    roof: "thatch",
    house: "khata",
  },
  kniazivstvo: {
    cloth: "#27406e",
    cloth2: "#dfe3e6",
    metal: "#d4ae5a",
    wash: ["#e6e2d6", "#dcd8cc", "#d6d9d6"],
    roof: "slate",
    house: "log",
  },
  zona: {
    cloth: "#a5552c",
    cloth2: "#8c8a68",
    metal: "#8a7a58",
    wash: ["#b9b7a6", "#a7a99c", "#b7ab93"],
    roof: "rust",
    house: "shed",
  },
};

/** The first look at the town, from the far bank over the river: where the eye is and what it looks at. */
export const arrival: ReadonlyArray<{ eye: Spot; look: Spot }> = [
  { eye: [-168, 58, 176], look: [-50, 16, 50] },
  { eye: [-104, 50, 142], look: [-20, 18, 30] },
  { eye: [-34, 48, 146], look: [0, 16, 0] },
];
/** From here the flight round the town goes down to the bridge. */
export const descent: ReadonlyArray<{ eye: Spot; look: Spot }> = [
  { eye: [60, 34, 168], look: [18, 10, 80] },
  { eye: [19.6, 12.4, 134], look: [15, heights.low + 3, 72] },
];
