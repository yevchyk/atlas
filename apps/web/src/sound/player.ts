import { recipeOf, type SoundName, synth } from "./synth";

const KEY = "atlas.sound";
/** Enough for horns and thunder, and half the work of a full rate. */
const RATE = 24_000;
/** One sound does not start again sooner than this, seconds, a long one than a third of itself: no machine guns. */
const GAP = 0.035;
/** So many voices at once at most. */
const VOICES = 26;

interface Way {
  /** 0..1, on top of the sound's own loudness. */
  volume?: number;
  /** −1 left, 1 right. */
  pan?: number;
  /** Speed: 1 as it is, 0.8 lower and slower. */
  rate?: number;
  /** Seconds from now. */
  wait?: number;
}

/** The wall between the game and the loudspeaker. Silent until the first touch: browsers want it so. */
class Player {
  private context: AudioContext | null = null;
  private out: GainNode | null = null;
  private room: ConvolverNode | null = null;
  private buffers = new Map<SoundName, AudioBuffer>();
  private last = new Map<SoundName, number>();
  private loops = new Map<SoundName, { gain: GainNode; source: AudioBufferSourceNode }>();
  private voices = 0;
  private listeners = new Set<() => void>();
  private on = read();

  get enabled(): boolean {
    return this.on;
  }
  set enabled(on: boolean) {
    this.on = on;
    try {
      localStorage.setItem(KEY, on ? "on" : "off");
    } catch {
      // Private mode: the choice lives till the page is closed.
    }
    if (on) this.wake();
    if (this.out && this.context) this.out.gain.setTargetAtTime(on ? 1 : 0, this.context.currentTime, 0.05);
    if (on) {
      this.play("order");
      this.shake(20);
    }
    for (const f of this.listeners) f();
  }
  watch(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The first touch anywhere opens the sound; leaving the page hushes it. */
  arm(): void {
    if (typeof window === "undefined" || typeof AudioContext === "undefined") return;
    const open = () => this.wake();
    for (const name of ["pointerup", "keydown"] as const) window.addEventListener(name, open, { passive: true });
    // Buttons and links of the game answer the finger; orders have a drum of their own.
    document.addEventListener("click", (e) => {
      const pressed = e.target instanceof Element ? e.target.closest(".fb button, .fb a") : null;
      if (pressed && !pressed.closest(".fb-order, .fb-spell, .fb-tag")) this.play("tap");
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) void this.context?.suspend();
      else if (this.on) void this.context?.resume();
    });
  }

  private wake(): void {
    if (!this.on) return;
    if (!this.context) {
      try {
        this.context = new AudioContext({ latencyHint: "interactive" });
      } catch {
        return;
      }
      const c = this.context;
      this.out = new GainNode(c, { gain: 1 });
      // Many blows at once must not crackle.
      const press = new DynamicsCompressorNode(c, { threshold: -16, ratio: 6, attack: 0.004, release: 0.18 });
      this.out.connect(press).connect(c.destination);
      this.room = new ConvolverNode(c, { buffer: echo(c) });
      this.room.connect(new GainNode(c, { gain: 0.32 })).connect(this.out);
    }
    if (this.context.state === "suspended" && !document.hidden) void this.context.resume();
  }

  private buffer(name: SoundName): AudioBuffer | null {
    const c = this.context;
    if (!c) return null;
    let b = this.buffers.get(name);
    if (!b) {
      const samples = synth(name, RATE);
      b = c.createBuffer(1, samples.length, RATE);
      b.getChannelData(0).set(samples);
      this.buffers.set(name, b);
    }
    return b;
  }

  /** Makes sounds beforehand, one per breath, so that the first volley does not stop the picture. */
  async prepare(names: readonly SoundName[]): Promise<void> {
    for (const name of names) {
      if (!this.on || !this.context) return;
      this.buffer(name);
      await new Promise((r) => setTimeout(r, 12));
    }
  }

  play(name: SoundName, { volume = 1, pan = 0, rate = 1, wait = 0 }: Way = {}): void {
    const [c, out, room] = [this.context, this.out, this.room];
    if (!this.on || !c || !out || !room || c.state !== "running" || volume < 0.02 || this.voices >= VOICES) return;
    const at = c.currentTime + wait;
    const { seconds, gain: loud } = recipeOf(name);
    const gap = seconds > 1 ? seconds * 0.33 : GAP;
    if (Math.abs(at - (this.last.get(name) ?? -9)) < gap) return;
    const buffer = this.buffer(name);
    if (!buffer) return;
    this.last.set(name, at);
    const source = new AudioBufferSourceNode(c, { buffer, playbackRate: rate });
    const gain = new GainNode(c, { gain: loud * Math.min(1, volume) });
    source.connect(gain);
    const side = new StereoPannerNode(c, { pan: Math.max(-0.8, Math.min(0.8, pan)) });
    gain.connect(side);
    side.connect(out);
    side.connect(room);
    this.voices++;
    source.onended = () => {
      this.voices--;
      side.disconnect();
    };
    source.start(at);
  }

  /** How loud a loop is now; zero for long enough stops it. */
  hum(name: SoundName, volume: number): void {
    const [c, out] = [this.context, this.out];
    if (!c || !out) return;
    let l = this.loops.get(name);
    if (!l) {
      if (!this.on || volume < 0.02 || c.state !== "running") return;
      const buffer = this.buffer(name);
      if (!buffer) return;
      const source = new AudioBufferSourceNode(c, { buffer, loop: true });
      const gain = new GainNode(c, { gain: 0 });
      source.connect(gain).connect(out);
      source.start();
      l = { gain, source };
      this.loops.set(name, l);
    }
    l.gain.gain.setTargetAtTime(recipeOf(name).gain * Math.min(1, volume), c.currentTime, 0.35);
  }

  hush(): void {
    const c = this.context;
    for (const { gain, source } of this.loops.values()) {
      if (c) gain.gain.setTargetAtTime(0, c.currentTime, 0.2);
      source.stop((c?.currentTime ?? 0) + 1);
    }
    this.loops.clear();
  }

  /** A shake of the phone, where there is one that can. */
  shake(pattern: number | number[]): void {
    if (this.on && typeof navigator !== "undefined" && navigator.vibrate && navigator.userActivation?.hasBeenActive)
      navigator.vibrate(pattern);
  }
}

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

/** The answer of an open field with houses at its edge. */
function echo(c: AudioContext): AudioBuffer {
  const seconds = 1.6;
  const b = c.createBuffer(2, c.sampleRate * seconds, c.sampleRate);
  for (let k = 0; k < 2; k++) {
    const d = b.getChannelData(k);
    let soft = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / c.sampleRate;
      soft += ((Math.random() * 2 - 1) * Math.exp(-t * 4.2) - soft) * 0.35;
      d[i] = soft * (t < 0.03 ? t / 0.03 : 1);
    }
  }
  return b;
}

export const sound = new Player();
