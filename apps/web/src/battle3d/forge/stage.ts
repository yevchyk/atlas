import { type BakedModel, buildModel, type ClipName, Crowd, lodFor, nationPalettes, pixelsTall } from "@atlas/models";
import type { ModelRecipe } from "@atlas/shared";
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PointLight,
  Points,
  PointsMaterial,
  Scene,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector3,
  WebGLRenderer,
} from "three";
import { type Daylight, daylight } from "../light";
import { surface } from "../tiles";

interface Shown {
  model: BakedModel;
  crowd: Crowd;
}

/** Where the fighters of the "squad" picture stand: three uneven ranks. */
function ranks(count: number, gap: number): Array<{ x: number; z: number; seed: number }> {
  const columns = Math.min(8, Math.max(2, Math.ceil(Math.sqrt(count * 2))));
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / columns);
    const inRow = Math.min(columns, count - row * columns);
    const seed = (i * 0.618034) % 1;
    return {
      x: ((i % columns) - (inRow - 1) / 2 + (seed - 0.5) * 0.24) * gap,
      z: -row * gap * 1.15 + (((i * 0.381966) % 1) - 0.5) * 0.3 * gap,
      seed,
    };
  });
}

/** What stands behind a fighter on a card; on the page the painted forge shows through instead. */
const dusk = new Color("#2a2620");
const SPARKS = 46;

/** The floor of the forge: near stones are warm, the edge melts into the picture behind. */
function edge(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const c = canvas.getContext("2d");
  if (c) {
    const g = c.createRadialGradient(128, 128, 20, 128, 128, 126);
    g.addColorStop(0, "#fff");
    g.addColorStop(0.45, "#ddd");
    g.addColorStop(1, "#000");
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
  }
  return new CanvasTexture(canvas);
}

/** The platform of the forge: one fighter or a squad between the grey light of a window and the fire. */
export class Stage {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(30, 1, 0.05, 400);
  private light: Daylight;
  private shown: Shown | null = null;
  private skin: Texture | null = null;
  private clip: ClipName = "idle";
  private since = 0;
  private squad = 0;
  private spacing = 1.4;
  private yaw = 0.5;
  private pitch = 0.14;
  private near = 1;
  private at = new Vector3();
  private fingers = new Map<number, { x: number; y: number }>();
  private raf = 0;
  private watch: ResizeObserver;
  private touched = false;
  private off = new AbortController();
  private fire = new PointLight("#ff8a3c", 30, 0, 1.7);
  private floor: Mesh<CircleGeometry, MeshStandardMaterial>;
  private sparks: Points<BufferGeometry, PointsMaterial>;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.light = daylight(this.renderer, this.scene, { reach: 7, shadowPixels: 1024 });
    // A grey window on one side, the fire of the hearth on the other.
    this.light.sun.intensity = 1.9;
    this.light.sun.color.set("#cfdbe6");
    this.scene.environmentIntensity = 0.62;
    this.scene.add(this.fire);
    const stones = new MeshStandardMaterial({ color: "#5d554b", roughness: 0.92, transparent: true, alphaMap: edge() });
    surface("cobbles").then((picture) => {
      if (this.off.signal.aborted) return;
      const own = picture.clone();
      own.repeat.set(3, 3);
      own.needsUpdate = true;
      stones.map = own;
      stones.color.set("#a89a88");
      stones.needsUpdate = true;
    });
    this.floor = new Mesh(new CircleGeometry(1, 48), stones);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);
    const dust = new BufferGeometry();
    dust.setAttribute("position", new BufferAttribute(new Float32Array(SPARKS * 3), 3));
    this.sparks = new Points(
      dust,
      new PointsMaterial({
        color: "#ffa04a",
        size: 0.035,
        transparent: true,
        opacity: 0.85,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.sparks.frustumCulled = false;
    this.scene.add(this.sparks);
    this.watch = new ResizeObserver(() => this.fit());
    this.watch.observe(canvas);
    this.listen();
    const loop = (ms: number) => {
      this.raf = requestAnimationFrame(loop);
      this.draw(ms / 1000);
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** Builds the figure anew. Colours alone go through `paint`, which is instant. */
  show(recipe: ModelRecipe): BakedModel {
    const model = buildModel(recipe, { lods: [0, 1] });
    const crowd = new Crowd(model, 48);
    crowd.setSkin(this.skin);
    this.scene.add(crowd.group);
    const first = this.shown === null;
    this.shown?.crowd.dispose();
    this.shown = { model, crowd };
    if (first) this.near = 1;
    return model;
  }

  paint(recipe: ModelRecipe): void {
    this.shown?.crowd.setPalettes([{ ...nationPalettes[recipe.nation], ...recipe.palette }]);
  }

  async wear(url: string | null): Promise<void> {
    this.skin?.dispose();
    this.skin = null;
    if (url) {
      const texture = await new TextureLoader().loadAsync(url);
      texture.colorSpace = SRGBColorSpace;
      texture.flipY = false;
      texture.anisotropy = 4;
      this.skin = texture;
    }
    this.shown?.crowd.setSkin(this.skin);
  }

  play(clip: ClipName): void {
    this.clip = clip;
    this.since = performance.now() / 1000;
  }

  /** 0 shows one fighter. */
  setSquad(count: number, spacing: number): void {
    this.squad = count;
    this.spacing = spacing;
    this.near = 1;
    this.pitch = count > 0 ? 0.34 : 0.14;
  }

  /** A small upright picture of the figure for its card. */
  portrait(width = 256, height = 374): string {
    const [w, h] = [this.canvas.clientWidth, this.canvas.clientHeight];
    const before = { squad: this.squad, yaw: this.yaw, pitch: this.pitch, near: this.near, clip: this.clip };
    Object.assign(this, { squad: 0, yaw: 0.42, pitch: 0.06, near: 0.62, clip: "idle" });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.scene.background = dusk;
    this.draw(this.since + 0.3, 0.66);
    const url = this.canvas.toDataURL("image/webp", 0.86);
    this.scene.background = null;
    Object.assign(this, before);
    if (w > 0 && h > 0) this.fit();
    return url;
  }

  private fit(): void {
    const [w, h] = [this.canvas.clientWidth, this.canvas.clientHeight];
    if (w === 0 || h === 0) return;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
  }

  private draw(now: number, aim = 0.46): void {
    if (!this.shown) return;
    const { model, crowd } = this.shown;
    if (!this.touched && this.squad === 0) this.yaw = 0.5 + Math.sin(now * 0.25) * 0.55;
    const count = Math.max(1, this.squad);
    const places = this.squad === 0 ? [{ x: 0, z: 0, seed: 0.5 }] : ranks(count, this.spacing);
    const wide = Math.max(model.radius * 2.4, ...places.map((p) => Math.abs(p.x) * 2 + model.radius * 2));
    const deep = Math.max(0, ...places.map((p) => -p.z));
    const lift = model.flying ? model.height * 0.35 : 0;
    // Room for the buttons under the figure and for a raised weapon over it.
    const tall = model.height * 1.34 + lift;
    const half = Math.tan((this.camera.fov * Math.PI) / 360);
    const away = (Math.max(tall / 2 / half, wide / 2 / half / this.camera.aspect) + model.radius) * this.near;
    this.at.set(0, tall * aim - model.height * 0.13, -deep / 2);
    const flat = Math.cos(this.pitch) * away;
    this.camera.position.set(
      this.at.x + Math.sin(this.yaw) * flat,
      Math.max(0.12, this.at.y + Math.sin(this.pitch) * away),
      this.at.z + Math.cos(this.yaw) * flat,
    );
    this.camera.lookAt(this.at);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    const info = model.clips[this.clip];
    const run = now - this.since;
    crowd.begin();
    for (const [i, p] of places.entries()) {
      // One-off clips repeat with a pause, everybody a little out of step.
      const time = info.loop
        ? now + p.seed * 7
        : Math.max(0, run - p.seed * (count > 1 ? 0.6 : 0)) % (info.seconds + 0.8);
      const lod = lodFor(pixelsTall(model.height, away, this.camera, this.canvas.height), 210, 0);
      crowd.add(i, lod, { x: p.x, y: lift, z: p.z, yaw: 0, clip: this.clip, time, dye: p.seed });
    }
    crowd.end();
    this.warm(now, wide, tall, deep);
    this.renderer.render(this.scene, this.camera);
  }

  /** The fire breathes, sparks rise from it, the floor is as wide as those who stand on it. */
  private warm(now: number, wide: number, tall: number, deep: number): void {
    const reach = Math.max(wide, deep) * 0.95 + 1.2;
    this.floor.scale.setScalar(reach);
    this.floor.position.z = -deep / 2;
    // The hearth stays behind the right shoulder of whoever looks.
    const [side, back] = [Math.cos(this.yaw), Math.sin(this.yaw)];
    const at = { x: side * wide * 0.75 - back * wide * 0.5, z: -back * wide * 0.75 - side * wide * 0.5 - deep / 2 };
    this.fire.position.set(at.x, tall * 0.36, at.z);
    const breath = 1 + Math.sin(now * 9.1) * 0.05 + Math.sin(now * 5.3 + 1) * 0.07 + Math.sin(now * 23) * 0.03;
    this.fire.intensity = 13 * (wide * 0.8) ** 1.7 * breath;
    const place = this.sparks.geometry.getAttribute("position") as BufferAttribute;
    for (let i = 0; i < SPARKS; i++) {
      const seed = (i * 0.618034) % 1;
      const life = (now * (0.13 + seed * 0.12) + seed * 9) % 1;
      place.setXYZ(
        i,
        at.x + (seed - 0.5) * wide * 1.6 + Math.sin(now * 1.3 + i) * 0.14,
        life * tall * 1.05,
        at.z + (((i * 0.381966) % 1) - 0.5) * wide,
      );
    }
    place.needsUpdate = true;
  }

  private listen(): void {
    const { signal } = this.off;
    const c = this.canvas;
    c.addEventListener(
      "pointerdown",
      (e) => {
        this.touched = true;
        c.setPointerCapture(e.pointerId);
        this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      },
      { signal },
    );
    c.addEventListener(
      "pointermove",
      (e) => {
        const old = this.fingers.get(e.pointerId);
        if (!old) return;
        const others = [...this.fingers].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
        const other = others[0];
        if (other) {
          const before = Math.hypot(old.x - other.x, old.y - other.y);
          const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
          this.zoom(before / Math.max(1, after));
        } else {
          this.yaw -= (e.clientX - old.x) * 0.009;
          this.pitch = Math.min(1.2, Math.max(-0.1, this.pitch + (e.clientY - old.y) * 0.006));
        }
        this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      },
      { signal },
    );
    for (const name of ["pointerup", "pointercancel"] as const) {
      c.addEventListener(name, (e) => this.fingers.delete(e.pointerId), { signal });
    }
    c.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.001));
      },
      { signal, passive: false },
    );
  }

  private zoom(by: number): void {
    this.near = Math.min(3, Math.max(0.35, this.near * by));
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.off.abort();
    this.watch.disconnect();
    this.shown?.crowd.dispose();
    this.skin?.dispose();
    this.light.dispose();
    this.floor.geometry.dispose();
    this.floor.material.alphaMap?.dispose();
    this.floor.material.dispose();
    this.sparks.geometry.dispose();
    this.sparks.material.dispose();
    this.renderer.dispose();
  }
}
