/**
 * Every sound of the game is computed: no files to load and nobody's recordings to credit.
 * Each function fills samples between −1 and 1 at the given rate. The same input gives the same sound.
 */
type Voice = (t: number) => number;

const tau = Math.PI * 2;

/** White noise with a seed. */
function hiss(seed: number): () => number {
  let s = seed | 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2147483648 - 1;
  };
}

/** A resonant filter; `band` lets only the neighbourhood of a frequency through. */
function filter(rate: number, kind: "low" | "high" | "band") {
  let [low, band] = [0, 0];
  return (x: number, hz: number, q = 0.7): number => {
    const f = 2 * Math.sin((Math.PI * Math.min(hz, rate / 6.5)) / rate);
    const high = x - low - band / q;
    band += f * high;
    low += f * band;
    return kind === "low" ? low : kind === "high" ? high : band / q;
  };
}

const fall = (t: number, seconds: number) => (t < 0 ? 0 : Math.exp((-t * 4.6) / seconds));
const rise = (t: number, seconds: number) => Math.min(1, Math.max(0, t / seconds));

function fill(rate: number, seconds: number, voice: Voice, loud = 0.9): Float32Array {
  const out = new Float32Array(Math.round(rate * seconds));
  let top = 1e-6;
  for (let i = 0; i < out.length; i++) {
    const v = voice(i / rate);
    out[i] = v;
    top = Math.max(top, Math.abs(v));
  }
  // The end fades, or it would click.
  const tail = Math.round(rate * 0.012);
  for (let i = 0; i < out.length; i++)
    out[i] = ((out[i] as number) / top) * loud * Math.min(1, (out.length - 1 - i) / tail);
  return out;
}

/** The start of a loop is the continuation of its end. */
function loop(rate: number, seconds: number, voice: Voice, loud = 0.8): Float32Array {
  const seam = Math.round(rate * 0.35);
  const whole = fill(rate, seconds + 0.35, voice, loud);
  const out = whole.slice(0, whole.length - seam);
  for (let i = 0; i < seam; i++) {
    const k = i / seam;
    out[i] = (out[i] as number) * Math.sqrt(k) + (whole[out.length + i] as number) * Math.sqrt(1 - k);
  }
  return out;
}

/** A horn of the steppe: harmonics that open as the breath grows. Notes: start, length, pitch. */
function horn(notes: ReadonlyArray<readonly [at: number, long: number, hz: number]>, players = 2) {
  return (rate: number, seconds: number): Voice => {
    const air = hiss(17);
    const soft = filter(rate, "band");
    const phases = notes.map(() => new Float64Array(players));
    return (t) => {
      let sum = 0;
      notes.forEach(([at, long, hz], n) => {
        const u = t - at;
        if (u < 0 || u > long + 0.35) return;
        const breath = rise(u, 0.09) * (u > long ? fall(u - long, 0.32) : 1) * (0.82 + 0.18 * rise(u, 0.5));
        const slide = 1 - 0.06 * Math.exp(-u * 16);
        const shake = 1 + 0.006 * Math.sin(tau * 5.1 * u) * rise(u - 0.35, 0.5);
        for (let k = 0; k < players; k++) {
          const list = phases[n] as Float64Array;
          list[k] = (list[k] as number) + (hz * slide * shake * (1 + (k - (players - 1) / 2) * 0.007)) / rate;
          const p = (list[k] as number) * tau;
          const open = 0.35 + 0.55 * breath * rise(u, 0.25);
          let v = 0;
          let much = 1;
          for (let h = 1; h <= 9; h++) {
            v += Math.sin(p * h) * much;
            much *= open;
          }
          sum += v * breath * 0.3;
        }
        sum += soft(air(), hz * 3, 2) * breath * 0.05;
      });
      void seconds;
      return Math.tanh(sum * 0.8);
    };
  };
}

function drum(rate: number, seed: number, hz: number, long: number) {
  const skin = hiss(seed);
  const low = filter(rate, "low");
  let phase = 0;
  return (u: number): number => {
    if (u < 0 || u > long * 1.6) return 0;
    phase += (hz * (1 + 1.1 * Math.exp(-u * 26))) / rate;
    return Math.sin(tau * phase) * fall(u, long) + low(skin(), 900) * fall(u, 0.05) * 0.7;
  };
}

/** Many short blows at given moments, each made by `make`. */
function many(moments: readonly number[], make: (index: number) => (u: number) => number, long: number): Voice {
  const voices = moments.map((at, i) => ({ at, v: make(i) }));
  return (t) => {
    let sum = 0;
    for (const { at, v } of voices) if (t >= at && t < at + long) sum += v(t - at);
    return sum;
  };
}

/** Moments scattered evenly with a jitter. */
function scatter(count: number, seconds: number, seed: number): number[] {
  const r = hiss(seed);
  return Array.from({ length: count }, (_, i) => ((i + 0.5 + r() * 0.48) / count) * seconds);
}

const ring = [1, 2.32, 2.93, 3.87, 5.12, 6.61] as const;
function blade(rate: number, seed: number, hz: number, long: number) {
  const r = hiss(seed);
  const spread = ring.map((k) => k * (1 + r() * 0.05));
  const strike = hiss(seed + 5);
  const bright = filter(rate, "high");
  return (u: number): number => {
    let v = 0;
    spread.forEach((k, i) => {
      v += (Math.sin(tau * hz * k * u) * fall(u, long / (1 + i * 0.45))) / (1 + i * 0.4);
    });
    return v * 0.4 + bright(strike(), 2600) * fall(u, 0.03) * 0.8;
  };
}

function thud(rate: number, seed: number, hz: number, long: number) {
  const n = hiss(seed);
  const body = filter(rate, "band");
  return (u: number): number => body(n(), hz * (1 + 0.6 * fall(u, 0.03)), 1.6) * fall(u, long) * rise(u, 0.002);
}

function gun(rate: number, seed: number) {
  const [n, m] = [hiss(seed), hiss(seed + 3)];
  const [low, tail] = [filter(rate, "low"), filter(rate, "band")];
  return (u: number): number =>
    n() * fall(u, 0.035) * 1.1 +
    low(m(), 260) * fall(u, 0.22) * 2.4 +
    tail(n(), 700 + 900 * fall(u, 0.2), 0.8) * fall(u, 0.75) * 0.42;
}

/** Many throats at once: a short closed "hu" that rolls and opens into a long "ra". */
function shout(rate: number, people: number, seed: number): Voice {
  const r = hiss(seed);
  const some = () => (r() + 1) / 2;
  const men = Array.from({ length: people }, () => ({
    hz: 112 + 96 * some(),
    late: 0.1 * some(),
    shake: 4 + 3 * some(),
    phase: some(),
  }));
  const [throat, mouth] = [filter(rate, "band"), filter(rate, "band")];
  const breath = hiss(seed + 9);
  return (t) => {
    let sum = 0;
    for (const m of men) {
      const u = t - m.late;
      if (u < 0) continue;
      const pitch = 0.8 + 0.5 * rise(u, 0.3) - 0.24 * rise(u - 0.6, 0.6);
      m.phase += (m.hz * pitch * (1 + 0.012 * Math.sin(tau * m.shake * u))) / rate;
      const saw = (m.phase % 1) * 2 - 1;
      sum += saw * rise(u, 0.05) * (u > 0.72 ? fall(u - 0.72, 0.6) : 1);
    }
    const open = rise(t - 0.2, 0.13);
    const roll = t > 0.13 && t < 0.27 ? 0.6 + 0.4 * Math.sin(tau * 27 * t) : 1;
    const source = ((sum / people) * 2 + breath() * 0.16 * rise(t, 0.05) * fall(t - 0.5, 0.8)) * roll;
    return throat(source, 360 + 400 * open, 2.6) + mouth(source, 840 + 420 * open, 3.4) * 0.75 * (0.3 + 0.7 * open);
  };
}

interface Recipe {
  seconds: number;
  loop?: true;
  /** How loud next to the others. */
  gain: number;
  make: (rate: number, seconds: number) => Voice;
}

/** What the game can sound like. */
export const recipes = {
  /** The own side goes. */
  horn: {
    seconds: 3,
    gain: 0.5,
    make: horn(
      [
        [0, 0.42, 146.8],
        [0.5, 1.9, 220],
      ],
      3,
    ),
  },
  /** The enemy goes: lower, and out of tune. */
  "horn-foe": {
    seconds: 3.1,
    gain: 0.5,
    make: horn(
      [
        [0, 1.1, 92.5],
        [1.15, 1.5, 87.3],
        [0.05, 2.5, 61.7],
      ],
      2,
    ),
  },
  victory: {
    seconds: 4.4,
    gain: 0.6,
    make: horn(
      [
        [0, 0.24, 196],
        [0.3, 0.24, 196],
        [0.6, 0.5, 261.6],
        [1.2, 0.42, 293.7],
        [1.7, 2.2, 392],
        [1.72, 2.2, 293.7],
        [1.74, 2.2, 196],
      ],
      2,
    ),
  },
  defeat: {
    seconds: 4.2,
    gain: 0.55,
    make: horn(
      [
        [0, 0.9, 146.8],
        [1, 0.9, 130.8],
        [2, 1.8, 98],
        [2.03, 1.8, 116.5],
      ],
      2,
    ),
  },
  drums: {
    seconds: 2.6,
    gain: 0.8,
    make: (rate) => many([0, 0.42, 0.84, 1.05, 1.26], (i) => drum(rate, 40 + i, i % 2 ? 62 : 54, 0.8), 1.3),
  },
  order: { seconds: 0.4, gain: 0.35, make: (rate) => many([0, 0.09], (i) => drum(rate, 60 + i, 118, 0.16), 0.3) },
  /** A squad answers a word of its leader. */
  cry: { seconds: 1.5, gain: 0.5, make: (rate) => shout(rate, 14, 171) },
  /** One clash of blades; played at different speeds it is never the same twice. */
  blade: { seconds: 0.55, gain: 0.2, make: (rate) => blade(rate, 3, 1120, 0.45) },
  blow: { seconds: 0.26, gain: 0.45, make: (rate) => thud(rate, 9, 170, 0.16) },
  /** Two lines meet: shields, blades and bodies at once. */
  clash: {
    seconds: 1.3,
    gain: 0.6,
    make: (rate) => {
      const steel = many(scatter(15, 0.8, 4), (i) => blade(rate, 20 + i, 760 + (i % 5) * 210, 0.3), 0.4);
      const wood = many(scatter(12, 0.7, 8), (i) => thud(rate, 50 + i, 130 + (i % 4) * 55, 0.2), 0.3);
      return (t) => (steel(t) * 0.3 + wood(t) * 1.5) * (0.4 + fall(t, 1.2));
    },
  },
  arrows: {
    seconds: 0.9,
    gain: 0.3,
    make: (rate) =>
      many(
        scatter(9, 0.5, 6),
        (i) => {
          const n = hiss(70 + i);
          const f = filter(rate, "band");
          return (u) => f(n(), 3200 - 2300 * rise(u, 0.3) + i * 40, 3) * rise(u, 0.03) * fall(u, 0.3);
        },
        0.36,
      ),
  },
  shot: { seconds: 0.9, gain: 0.42, make: (rate) => gun(rate, 11) },
  cannon: {
    seconds: 1.9,
    gain: 0.9,
    make: (rate) => {
      const boom = drum(rate, 21, 40, 1.4);
      const crack = gun(rate, 27);
      const n = hiss(31);
      const low = filter(rate, "low");
      return (t) => boom(t) * 1.3 + crack(t) * 0.7 + low(n(), 190) * fall(t, 1.6) * 1.8;
    },
  },
  /** A gate or a wall gives way. */
  breach: {
    seconds: 1.8,
    gain: 0.9,
    make: (rate) => {
      const snaps = many(
        [0, 0.05, 0.09, 0.2, 0.26, 0.37, 0.52, 0.6, 0.83],
        (i) => thud(rate, 80 + i, 320 + ((i * 137) % 520), 0.09),
        0.2,
      );
      const fallDown = drum(rate, 99, 46, 0.9);
      const n = hiss(101);
      const low = filter(rate, "low");
      return (t) => snaps(t) * 1.8 + fallDown(t - 0.24) * 1.1 + low(n(), 420) * fall(t - 0.22, 1.3) * 0.9;
    },
  },
  fire: {
    seconds: 1.7,
    gain: 0.6,
    make: (rate) => {
      const n = hiss(111);
      const low = filter(rate, "low");
      const cracks = many(scatter(22, 1.4, 113), (i) => thud(rate, 120 + i, 1400 + (i % 7) * 260, 0.02), 0.05);
      return (t) => low(n(), 300 + 900 * fall(t, 0.8)) * rise(t, 0.12) * fall(t, 1.6) * 2 + cracks(t) * 0.5;
    },
  },
  magic: {
    seconds: 1.7,
    gain: 0.3,
    make: (rate) => {
      const n = hiss(131);
      const f = filter(rate, "band");
      const tones = [523.3, 659.3, 784, 1046.5, 1318.5];
      return (t) =>
        tones.reduce((sum, hz, i) => {
          const u = t - i * 0.085;
          return sum + (u > 0 ? Math.sin(tau * hz * u + 0.7 * Math.sin(tau * hz * 2.01 * u)) * fall(u, 1.1) : 0);
        }, 0) *
          0.3 +
        f(n(), 1400 + 2600 * rise(t, 0.8), 4) * rise(t, 0.3) * fall(t, 1.2) * 0.4;
    },
  },
  /** A large beast. */
  roar: {
    seconds: 1.5,
    gain: 0.6,
    make: (rate) => {
      const n = hiss(141);
      const [mouth, chest] = [filter(rate, "band"), filter(rate, "low")];
      let phase = 0;
      return (t) => {
        const shape = rise(t, 0.12) * (t > 0.75 ? fall(t - 0.75, 0.7) : 1);
        phase += ((78 - 26 * rise(t, 1.3)) * (1 + 0.13 * n())) / rate;
        const throat = ((phase % 1) * 2 - 1) * (0.7 + 0.3 * Math.sin(tau * 27 * t));
        return (
          (mouth(throat + n() * 0.5, 480 + 340 * Math.sin(Math.PI * rise(t, 0.9)), 1.4) + chest(throat, 210) * 1.2) *
          shape
        );
      };
    },
  },
  coins: {
    seconds: 0.9,
    gain: 0.22,
    make: (rate) => many([0, 0.07, 0.16, 0.23, 0.36], (i) => blade(rate, 150 + i, 2300 + ((i * 331) % 900), 0.26), 0.4),
  },
  tap: { seconds: 0.07, gain: 0.16, make: (rate) => thud(rate, 161, 900, 0.035) },
  /** A mallet drives a stake into the ground. */
  peg: {
    seconds: 0.2,
    gain: 0.34,
    make: (rate) => {
      const [knock, ground] = [thud(rate, 83, 760, 0.03), thud(rate, 89, 150, 0.12)];
      const ring = (t: number, hz: number) => Math.sin(tau * hz * t) * fall(t, 0.07);
      return (t) => knock(t) * 0.8 + ground(t) * 0.9 + ring(t, 410) * 0.35 + ring(t, 640) * 0.16;
    },
  },
  /** Loops. A troop of riders, a crowd in a fight, the wind over the field. */
  hooves: {
    seconds: 2,
    loop: true,
    gain: 0.6,
    make: (rate, seconds) => {
      // Three beats and a pause, and every horse a little out of step.
      const r = hiss(171);
      const beats: number[] = [];
      for (let horse = 0; horse < 9; horse++) {
        const lag = r() * 0.2 + 0.2;
        for (let at = lag; at < seconds; at += 0.5) for (const b of [0, 0.11, 0.2]) beats.push(at + b + r() * 0.012);
      }
      return many(beats, (i) => thud(rate, 180 + i, 105 + (i % 6) * 26, 0.085), 0.12);
    },
  },
  crowd: {
    seconds: 4,
    loop: true,
    gain: 0.5,
    make: (rate, seconds) => {
      const throats = Array.from({ length: 7 }, (_, i) => {
        const n = hiss(300 + i);
        return { n, f: filter(rate, "band"), g: filter(rate, "band"), hz: 420 + i * 115, slow: 0.35 + i * 0.13 };
      });
      const steel = many(scatter(20, seconds, 333), (i) => blade(rate, 340 + i, 900 + (i % 6) * 190, 0.22), 0.3);
      const wood = many(scatter(24, seconds, 351), (i) => thud(rate, 360 + i, 140 + (i % 5) * 40, 0.14), 0.2);
      return (t) =>
        throats.reduce((sum, v, i) => {
          const swell = Math.max(0, Math.sin(tau * v.slow * t + i * 1.9)) ** 2;
          const x = v.n();
          return sum + (v.f(x, v.hz, 5) + v.g(x, v.hz * 2.4, 6) * 0.6) * (0.25 + swell);
        }, 0) *
          0.34 +
        steel(t) * 0.16 +
        wood(t) * 0.6;
    },
  },
  wind: {
    seconds: 6,
    loop: true,
    gain: 0.22,
    make: (rate) => {
      const n = hiss(401);
      const f = filter(rate, "band");
      return (t) =>
        f(n(), 330 + 150 * Math.sin((tau * t) / 6) + 60 * Math.sin((tau * t) / 2), 1.1) *
        (0.6 + 0.4 * Math.sin((tau * t) / 3 + 1));
    },
  },
} satisfies Record<string, Recipe>;

export type SoundName = keyof typeof recipes;
export const soundNames = Object.keys(recipes) as SoundName[];
export const recipeOf = (name: SoundName): Recipe => recipes[name];

export function synth(name: SoundName, rate: number): Float32Array {
  const r = recipeOf(name);
  const voice = r.make(rate, r.seconds);
  return r.loop ? loop(rate, r.seconds, voice) : fill(rate, r.seconds, voice);
}
