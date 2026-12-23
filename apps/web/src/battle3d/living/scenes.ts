/** Places are fractions of the picture: x and y of the middle, then half the width and half the height. */
type Spot = readonly [x: number, y: number, rx: number, ry: number];
type Rgb = readonly [number, number, number];

/** Hair, wings, cloth, grass. The spot sits on the free end: what holds the thing stays where it is. */
export interface Sway {
  at: Spot;
  /** The furthest it goes, fractions of the picture. */
  by: readonly [x: number, y: number];
  /** Radians a second. */
  speed?: number;
  /** Waves running through it: 0 moves as one piece, 20 flutters like a flag. */
  waves?: number;
}

export interface LivingScene {
  /** The fighter: stands nearer than everything behind. */
  body: Spot;
  /** The chest: where, how much, radians a second. */
  breath?: { at: Spot; by?: number; speed?: number };
  sways?: readonly Sway[];
  /** Fires, lamps and eyes. `lights`: colours what is painted around instead of shining. */
  glows?: ReadonlyArray<{ at: readonly [x: number, y: number, r: number]; color: Rgb; lights?: boolean }>;
  /** Steam from a mouth in time with the breath, or smoke that never stops. */
  plumes?: ReadonlyArray<{
    at: readonly [x: number, y: number, toX: number, toY: number];
    much?: number;
    smoke?: boolean;
  }>;
  falling?: { kind: Falling; much: number; wind?: number };
  /** How thick the mist is and at what height it lies. */
  mist?: readonly [much: number, height: number];
  haze?: Rgb;
  rain?: number;
  storm?: number;
}

type Falling = "snow" | "sparks" | "fireflies" | "leaves" | "ash";

/** Size, speed down and colour of everything that flies in the air; `shines` adds light. */
export const fallings: Record<Falling, { size: number; speed: number; color: Rgb; shines: boolean }> = {
  snow: { size: 0.8, speed: 0.11, color: [0.93, 0.95, 0.98], shines: false },
  sparks: { size: 0.38, speed: -0.13, color: [1, 0.48, 0.14], shines: true },
  fireflies: { size: 0.6, speed: -0.02, color: [0.62, 0.72, 0.24], shines: true },
  leaves: { size: 1.25, speed: 0.09, color: [0.42, 0.22, 0.1], shines: false },
  ash: { size: 0.6, speed: 0.045, color: [0.62, 0.6, 0.57], shines: false },
};

const fire: Rgb = [1, 0.5, 0.2];

/** How every painted card lives. A picture that is not here only breathes a little and shows its depth. */
export const scenes: Record<string, LivingScene> = {
  bear: {
    body: [0.55, 0.5, 0.52, 0.6],
    breath: { at: [0.55, 0.45, 0.42, 0.34], by: 0.03, speed: 1.2 },
    sways: [{ at: [0.1, 0.38, 0.17, 0.13], by: [0.004, 0.009], speed: 1.2 }],
    plumes: [{ at: [0.24, 0.265, -0.17, -0.035], much: 0.85 }],
    mist: [0.5, 0.75],
  },
  chort: {
    body: [0.52, 0.5, 0.32, 0.6],
    breath: { at: [0.48, 0.4, 0.2, 0.16], by: 0.028, speed: 2.1 },
    sways: [
      { at: [0.13, 0.62, 0.17, 0.12], by: [0.018, 0.012], speed: 2.4, waves: 6 },
      { at: [0.34, 0.2, 0.07, 0.05], by: [0.004, 0.009], speed: 4.1 },
      { at: [0.09, 0.55, 0.1, 0.26], by: [0.002, 0.008], speed: 7, waves: 50 },
    ],
    mist: [0.32, 0.8],
    rain: 0.2,
  },
  druzhynnyk: {
    body: [0.55, 0.6, 0.35, 0.4],
    sways: [
      { at: [0.86, 0.62, 0.32, 0.22], by: [0.008, 0.02], speed: 3.2, waves: 15 },
      { at: [0.24, 0.4, 0.09, 0.06], by: [0.003, 0.005], speed: 1.4 },
    ],
    falling: { kind: "snow", much: 0.85, wind: -0.13 },
  },
  gryphon: {
    body: [0.5, 0.48, 0.55, 0.42],
    breath: { at: [0.35, 0.46, 0.2, 0.17], by: 0.035, speed: 1.6 },
    sways: [
      { at: [0.86, 0.27, 0.26, 0.24], by: [0.007, 0.015], speed: 1.7, waves: 3 },
      { at: [0.33, 0.24, 0.1, 0.09], by: [-0.005, 0.01], speed: 1.7, waves: 3 },
      { at: [0.88, 0.6, 0.12, 0.12], by: [0.016, 0.007], speed: 1.3 },
    ],
    mist: [0.4, 0.6],
  },
  kharakternyk: {
    body: [0.42, 0.55, 0.5, 0.62],
    breath: { at: [0.38, 0.62, 0.4, 0.28], by: 0.022, speed: 1.3 },
    sways: [
      { at: [0.67, 0.16, 0.08, 0.13], by: [0.006, 0.003], speed: 1.6, waves: 8 },
      { at: [0.5, 0.44, 0.07, 0.11], by: [0.005, 0.002], speed: 1.4, waves: 8 },
    ],
    glows: [
      { at: [0.775, 0.268, 0.035], color: [0.9, 0.34, 0.06] },
      { at: [0.72, 0.36, 0.3], color: fire, lights: true },
    ],
    plumes: [{ at: [0.775, 0.245, 0.03, -0.22], much: 0.45, smoke: true }],
    falling: { kind: "sparks", much: 0.13 },
    mist: [0.35, 0.5],
  },
  kozak: {
    body: [0.48, 0.55, 0.52, 0.65],
    breath: { at: [0.47, 0.62, 0.45, 0.28], by: 0.02, speed: 1.35 },
    sways: [
      { at: [0.65, 0.24, 0.07, 0.12], by: [0.007, 0.002], speed: 1.8, waves: 10 },
      { at: [0.06, 0.12, 0.2, 0.22], by: [0.012, 0.003], speed: 1.3, waves: 7 },
    ],
    mist: [0.45, 0.35],
    rain: 0.25,
  },
  kruky: {
    body: [0.5, 0.4, 0.4, 0.35],
    sways: [
      { at: [0.1, 0.16, 0.3, 0.26], by: [0.012, 0.03], speed: 2.6, waves: 2 },
      { at: [0.92, 0.2, 0.28, 0.26], by: [-0.012, 0.03], speed: 2.6, waves: -2 },
      { at: [0.25, 0.62, 0.2, 0.14], by: [0.004, 0.014], speed: 2.6 },
      { at: [0.7, 0.75, 0.35, 0.2], by: [0.016, 0.009], speed: 1.1, waves: 5 },
    ],
    rain: 0.5,
    storm: 0.5,
  },
  litavytsia: {
    body: [0.52, 0.5, 0.35, 0.65],
    breath: { at: [0.55, 0.38, 0.18, 0.13], by: 0.025, speed: 1.3 },
    sways: [
      { at: [0.2, 0.24, 0.27, 0.17], by: [0.011, 0.013], speed: 2.3, waves: 14 },
      { at: [0.08, 0.6, 0.2, 0.35], by: [0.008, 0.007], speed: 1.3, waves: 3 },
      { at: [0.88, 0.4, 0.14, 0.24], by: [-0.008, 0.007], speed: 1.3, waves: 3 },
      { at: [0.55, 0.92, 0.35, 0.2], by: [0.008, 0.001], speed: 1.6, waves: 9 },
    ],
    storm: 0.7,
    mist: [0.25, 0.9],
  },
  luchnytsia: {
    body: [0.42, 0.55, 0.52, 0.68],
    breath: { at: [0.38, 0.5, 0.35, 0.2], by: 0.018, speed: 1.2 },
    sways: [
      { at: [0.27, 0.2, 0.06, 0.1], by: [0.005, 0.002], speed: 2, waves: 9 },
      { at: [0.85, 0.85, 0.25, 0.25], by: [0.007, 0.002], speed: 1.4, waves: 8 },
    ],
    plumes: [{ at: [0.42, 0.225, 0.17, 0.015], much: 0.6 }],
    falling: { kind: "snow", much: 0.55, wind: -0.05 },
  },
  mavka: {
    body: [0.45, 0.45, 0.55, 0.6],
    breath: { at: [0.22, 0.8, 0.4, 0.25], by: 0.02, speed: 1.5 },
    sways: [
      { at: [0.63, 0.75, 0.12, 0.17], by: [0.006, 0.003], speed: 1.5, waves: 9 },
      { at: [0.93, 0.12, 0.12, 0.16], by: [0.008, 0.003], speed: 1.7, waves: 8 },
      { at: [0.85, 0.62, 0.18, 0.05], by: [0, 0.005], speed: 2.2, waves: 9 },
    ],
    glows: [{ at: [0.55, 0.4, 0.55], color: [1, 0.55, 0.22], lights: true }],
    falling: { kind: "fireflies", much: 0.12 },
  },
  "moss-sentinel": {
    body: [0.5, 0.5, 0.48, 0.55],
    breath: { at: [0.52, 0.4, 0.3, 0.25], by: 0.025, speed: 0.9 },
    sways: [
      { at: [0.12, 0.5, 0.14, 0.2], by: [0.007, 0.006], speed: 0.9 },
      { at: [0.9, 0.55, 0.13, 0.2], by: [-0.006, 0.006], speed: 0.9 },
      { at: [0.24, 0.78, 0.14, 0.09], by: [0.004, 0.008], speed: 1.3, waves: 12 },
    ],
    glows: [
      { at: [0.556, 0.149, 0.022], color: [0.6, 0.44, 0.14] },
      { at: [0.594, 0.151, 0.022], color: [0.6, 0.44, 0.14] },
    ],
    falling: { kind: "fireflies", much: 0.12 },
    mist: [0.6, 0.6],
  },
  netopyry: {
    body: [0.5, 0.3, 0.55, 0.35],
    sways: [
      { at: [0.08, 0.2, 0.25, 0.24], by: [0.01, 0.026], speed: 3.4, waves: 2 },
      { at: [0.95, 0.15, 0.25, 0.22], by: [-0.01, 0.026], speed: 3.4, waves: -2 },
      { at: [0.65, 0.65, 0.35, 0.16], by: [0.014, 0.01], speed: 1.6, waves: 9 },
    ],
    mist: [0.25, 0.9],
    storm: 0.35,
  },
  pes: {
    body: [0.45, 0.45, 0.5, 0.45],
    breath: { at: [0.6, 0.3, 0.3, 0.16], by: 0.035, speed: 2.2 },
    sways: [
      { at: [0.95, 0.5, 0.06, 0.1], by: [0.012, 0.003], speed: 2.1 },
      { at: [0.09, 0.32, 0.06, 0.1], by: [0.004, 0.003], speed: 1.6 },
    ],
    plumes: [{ at: [0.33, 0.475, -0.12, 0.07], much: 0.8 }],
    falling: { kind: "ash", much: 0.2 },
    mist: [0.5, 0.55],
    rain: 0.2,
  },
  polianytsia: {
    body: [0.5, 0.6, 0.5, 0.7],
    breath: { at: [0.5, 0.55, 0.42, 0.25], by: 0.02, speed: 1.2 },
    sways: [
      { at: [0.32, 0.24, 0.05, 0.1], by: [0.005, 0.001], speed: 1.8, waves: 9 },
      { at: [0.12, 0.45, 0.16, 0.15], by: [0.003, 0.002], speed: 2.6, waves: 24 },
      { at: [0.88, 0.42, 0.16, 0.13], by: [0.003, 0.002], speed: 2.6, waves: 24 },
    ],
    plumes: [{ at: [0.57, 0.235, 0.16, 0.02], much: 0.55 }],
    falling: { kind: "snow", much: 0.4, wind: -0.03 },
  },
  rats: {
    body: [0.5, 0.65, 0.6, 0.45],
    sways: [
      { at: [0.25, 0.55, 0.35, 0.3], by: [0.005, 0.006], speed: 4.6, waves: 28 },
      { at: [0.75, 0.45, 0.35, 0.28], by: [-0.005, 0.006], speed: 5.2, waves: 31 },
      { at: [0.75, 0.8, 0.3, 0.2], by: [0.006, 0.005], speed: 4.1, waves: 22 },
      { at: [0.5, 0.25, 0.45, 0.1], by: [0.004, 0.005], speed: 5.7, waves: 40 },
    ],
    glows: [
      { at: [0.723, 0.118, 0.03], color: [1, 0.55, 0.15] },
      { at: [0.7, 0.18, 0.35], color: fire, lights: true },
    ],
    mist: [0.25, 0.3],
    rain: 0.12,
  },
  shukachka: {
    body: [0.6, 0.5, 0.55, 0.6],
    breath: { at: [0.75, 0.78, 0.35, 0.22], by: 0.022, speed: 1.4 },
    sways: [
      { at: [0.09, 0.25, 0.15, 0.22], by: [0.009, 0.002], speed: 1.5, waves: 8 },
      { at: [0.28, 0.5, 0.13, 0.08], by: [0.004, 0.004], speed: 3.1 },
      { at: [0.1, 0.7, 0.2, 0.18], by: [0.001, 0.005], speed: 2.2 },
    ],
    mist: [0.3, 0.55],
    falling: { kind: "ash", much: 0.14 },
  },
  stalker: {
    body: [0.42, 0.55, 0.42, 0.65],
    breath: { at: [0.4, 0.55, 0.38, 0.24], by: 0.026, speed: 1.1 },
    sways: [
      { at: [0.9, 0.8, 0.2, 0.22], by: [0.01, 0.002], speed: 1.5, waves: 10 },
      { at: [0.05, 0.3, 0.12, 0.15], by: [0.006, 0.002], speed: 1.5, waves: 8 },
    ],
    glows: [
      { at: [0.375, 0.148, 0.035], color: [0.16, 0.22, 0.22] },
      { at: [0.513, 0.16, 0.035], color: [0.16, 0.22, 0.22] },
    ],
    plumes: [{ at: [0.4, 0.335, -0.12, 0.06], much: 0.4 }],
    falling: { kind: "ash", much: 0.45, wind: 0.05 },
    mist: [0.55, 0.45],
    haze: [0.62, 0.61, 0.58],
  },
  "stone-giant": {
    body: [0.5, 0.45, 0.5, 0.5],
    breath: { at: [0.5, 0.33, 0.34, 0.2], by: 0.018, speed: 0.8 },
    sways: [
      { at: [0.14, 0.5, 0.14, 0.13], by: [0.007, 0.004], speed: 0.8 },
      { at: [0.88, 0.55, 0.14, 0.13], by: [-0.006, 0.004], speed: 0.8 },
    ],
    mist: [0.65, 0.65],
    rain: 0.35,
  },
  strilchynia: {
    body: [0.5, 0.55, 0.5, 0.7],
    breath: { at: [0.45, 0.52, 0.32, 0.2], by: 0.02, speed: 1.3 },
    sways: [
      { at: [0.82, 0.08, 0.22, 0.18], by: [0.013, 0.002], speed: 1.2, waves: 7 },
      { at: [0.2, 0.6, 0.05, 0.13], by: [0.004, 0.001], speed: 1.3 },
      { at: [0.61, 0.25, 0.05, 0.12], by: [0.006, 0.001], speed: 1.8, waves: 9 },
    ],
    glows: [{ at: [0.43, 0.645, 0.018], color: [0.8, 0.28, 0.05] }],
    plumes: [{ at: [0.43, 0.635, 0.12, -0.27], much: 0.6, smoke: true }],
    mist: [0.4, 0.4],
  },
  strilets: {
    body: [0.62, 0.5, 0.5, 0.55],
    breath: { at: [0.7, 0.85, 0.45, 0.2], by: 0.016, speed: 1.3 },
    sways: [
      { at: [0.18, 0.22, 0.2, 0.22], by: [0.008, 0.004], speed: 1.7, waves: 10 },
      { at: [0.45, 0.12, 0.2, 0.12], by: [0.005, 0.002], speed: 1.5, waves: 9 },
    ],
    glows: [{ at: [0.35, 0.4, 0.6], color: fire, lights: true }],
    falling: { kind: "sparks", much: 0.16, wind: 0.06 },
  },
  taran: {
    body: [0.5, 0.5, 0.6, 0.6],
    breath: { at: [0.38, 0.35, 0.3, 0.22], by: 0.025, speed: 1.5 },
    sways: [
      { at: [0.8, 0.38, 0.2, 0.25], by: [0.001, 0.004], speed: 1.25 },
      { at: [0.6, 0.48, 0.2, 0.08], by: [0.003, 0.002], speed: 2.4 },
      { at: [0.2, 0.62, 0.08, 0.12], by: [0.004, 0.002], speed: 1.7, waves: 9 },
    ],
    plumes: [
      { at: [0.41, 0.4, -0.02, 0.14], much: 0.7 },
      { at: [0.86, 0.45, 0.1, 0.08], much: 0.75 },
    ],
    mist: [0.4, 0.45],
    rain: 0.45,
  },
  vepr: {
    body: [0.45, 0.45, 0.55, 0.42],
    breath: { at: [0.6, 0.38, 0.35, 0.22], by: 0.035, speed: 2.8 },
    sways: [
      { at: [0.85, 0.38, 0.2, 0.08], by: [0.004, 0.015], speed: 5.2, waves: 20 },
      { at: [0.55, 0.17, 0.35, 0.07], by: [0.004, 0.004], speed: 3.4, waves: 26 },
      { at: [0.4, 0.05, 0.3, 0.1], by: [0.007, 0.001], speed: 1.4, waves: 8 },
    ],
    plumes: [{ at: [0.1, 0.61, -0.1, 0.08], much: 0.9 }],
    falling: { kind: "ash", much: 0.3, wind: 0.08 },
    mist: [0.35, 0.55],
  },
  vershnyk: {
    body: [0.52, 0.55, 0.45, 0.6],
    breath: { at: [0.42, 0.42, 0.26, 0.18], by: 0.022, speed: 1.4 },
    sways: [
      { at: [0.25, 0.08, 0.13, 0.08], by: [0.004, 0.017], speed: 4.6, waves: 22 },
      { at: [0.7, 0.55, 0.12, 0.09], by: [0.006, 0.004], speed: 1.9, waves: 12 },
      { at: [0.6, 0.45, 0.24, 0.07], by: [0.002, 0.004], speed: 2.3, waves: 5 },
    ],
    plumes: [{ at: [0.9, 0.845, 0.12, 0.05], much: 0.75 }],
    mist: [0.4, 0.5],
    rain: 0.15,
  },
  vidma: {
    body: [0.5, 0.5, 0.42, 0.6],
    breath: { at: [0.5, 0.36, 0.18, 0.13], by: 0.025, speed: 1.6 },
    sways: [
      { at: [0.24, 0.2, 0.27, 0.2], by: [0.012, 0.014], speed: 3.1, waves: 14 },
      { at: [0.28, 0.85, 0.35, 0.24], by: [0.007, 0.008], speed: 2.4, waves: 11 },
      { at: [0.05, 0.55, 0.12, 0.13], by: [0.004, 0.01], speed: 3.6, waves: 14 },
    ],
    falling: { kind: "ash", much: 0.12, wind: -0.18 },
    storm: 0.35,
    mist: [0.3, 0.8],
  },
  voievodynia: {
    body: [0.5, 0.55, 0.52, 0.65],
    breath: { at: [0.62, 0.5, 0.26, 0.18], by: 0.02, speed: 1.2 },
    sways: [
      { at: [0.88, 0.75, 0.2, 0.3], by: [0.008, 0.005], speed: 1.7, waves: 9 },
      { at: [0.33, 0.27, 0.07, 0.12], by: [0.006, 0.002], speed: 1.9, waves: 9 },
      { at: [0.17, 0.42, 0.1, 0.1], by: [0.004, 0.003], speed: 1.6, waves: 8 },
    ],
    plumes: [{ at: [0.32, 0.79, 0.14, 0.05], much: 0.75 }],
    falling: { kind: "snow", much: 0.4, wind: -0.04 },
  },
  vytiaz: {
    body: [0.5, 0.55, 0.5, 0.62],
    breath: { at: [0.36, 0.45, 0.28, 0.2], by: 0.018, speed: 1.2 },
    sways: [
      { at: [0.45, 0.9, 0.3, 0.18], by: [0.007, 0.002], speed: 1.5, waves: 9 },
      { at: [0.62, 0.4, 0.08, 0.12], by: [0.004, 0.002], speed: 1.8, waves: 9 },
    ],
    plumes: [{ at: [0.91, 0.755, 0.1, 0.07], much: 0.85 }],
    falling: { kind: "snow", much: 0.35, wind: -0.04 },
    mist: [0.25, 0.6],
  },
  wolf: {
    body: [0.52, 0.42, 0.4, 0.5],
    breath: { at: [0.45, 0.3, 0.27, 0.2], by: 0.032, speed: 1.9 },
    sways: [
      { at: [0.28, 0.02, 0.2, 0.09], by: [0.008, 0.004], speed: 1.8, waves: 8 },
      { at: [0.23, 0.45, 0.07, 0.12], by: [0.006, 0.002], speed: 1.4 },
    ],
    glows: [
      { at: [0.548, 0.24, 0.017], color: [0.2, 0.14, 0.03] },
      { at: [0.668, 0.236, 0.017], color: [0.2, 0.14, 0.03] },
    ],
    plumes: [{ at: [0.62, 0.375, 0.05, 0.13], much: 0.7 }],
    falling: { kind: "leaves", much: 0.13, wind: 0.05 },
    mist: [0.5, 0.45],
  },
  zmii: {
    body: [0.5, 0.45, 0.55, 0.5],
    breath: { at: [0.5, 0.52, 0.28, 0.2], by: 0.03, speed: 1.2 },
    sways: [
      { at: [0.15, 0.24, 0.23, 0.13], by: [0.009, 0.011], speed: 1.2 },
      { at: [0.5, 0.1, 0.16, 0.13], by: [0.01, 0.005], speed: 1 },
      { at: [0.85, 0.16, 0.22, 0.13], by: [-0.009, 0.011], speed: 1.35 },
      { at: [0.95, 0.6, 0.12, 0.2], by: [0.004, 0.005], speed: 1.2 },
    ],
    plumes: [
      { at: [0.07, 0.24, -0.02, -0.18], much: 0.75, smoke: true },
      { at: [0.94, 0.16, 0.02, -0.15], much: 0.75, smoke: true },
    ],
    mist: [0.55, 0.6],
    rain: 0.2,
  },
};

export const plain: LivingScene = { body: [0.5, 0.5, 0.45, 0.6], breath: { at: [0.5, 0.55, 0.4, 0.3], by: 0.02 } };
