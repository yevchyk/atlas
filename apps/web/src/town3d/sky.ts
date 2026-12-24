import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Fog,
  HemisphereLight,
  type IUniform,
  Mesh,
  PMREMGenerator,
  Points,
  type Scene,
  ShaderMaterial,
  Scene as SkyScene,
  SphereGeometry,
  type Texture,
  Vector3,
  type WebGLRenderer,
} from "three";

export type Hour = "morning" | "day" | "evening" | "night";
export const hours: readonly Hour[] = ["morning", "day", "evening", "night"];

export interface HourLook {
  zenith: string;
  haze: string;
  /** Lit and shaded sides of the clouds. */
  cloud: string;
  cloudShade: string;
  sun: string;
  power: number;
  /** Compass direction the light comes from (radians, 0 is south, grows to the east) and its height. */
  from: readonly [number, number];
  skyLight: string;
  earthLight: string;
  fill: number;
  mirror: number;
  exposure: number;
  /** How bright windows and lanterns are. */
  lamps: number;
  fog: readonly [number, number];
}

/** An hour after the rain, at four times of the day. */
export const hourLooks: Record<Hour, HourLook> = {
  morning: {
    zenith: "#6787a0",
    haze: "#d5c8b4",
    cloud: "#fff0d8",
    cloudShade: "#8c97a0",
    sun: "#ffdcaa",
    power: 3.3,
    from: [1.0, 0.36],
    skyLight: "#b9cadb",
    earthLight: "#5c5442",
    fill: 0.75,
    mirror: 0.6,
    exposure: 1.12,
    lamps: 0.4,
    fog: [120, 620],
  },
  day: {
    zenith: "#4c7390",
    haze: "#b9c2c1",
    cloud: "#fbf1de",
    cloudShade: "#77838c",
    sun: "#ffe6c0",
    power: 3.7,
    from: [-0.85, 0.72],
    skyLight: "#b4c9da",
    earthLight: "#5a5340",
    fill: 0.8,
    mirror: 0.62,
    exposure: 1.1,
    lamps: 0.3,
    fog: [170, 760],
  },
  evening: {
    zenith: "#43557a",
    haze: "#d39a74",
    cloud: "#ffc48a",
    cloudShade: "#6b5c70",
    sun: "#ffa964",
    power: 3.9,
    from: [-1.05, 0.27],
    skyLight: "#98a4c8",
    earthLight: "#5a463a",
    fill: 0.72,
    mirror: 0.6,
    exposure: 1.12,
    lamps: 1.3,
    fog: [130, 640],
  },
  night: {
    zenith: "#0a1428",
    haze: "#26384f",
    cloud: "#5d7391",
    cloudShade: "#141f33",
    sun: "#a9c4f2",
    power: 1.9,
    from: [-0.7, 0.66],
    // A bright moon: the first evening in a new castle has to be seen.
    skyLight: "#6f8fc4",
    earthLight: "#2b3547",
    fill: 1.15,
    mirror: 0.8,
    exposure: 1.42,
    lamps: 2.4,
    fog: [130, 680],
  },
};

/** The hour of the town follows the clock on the wall. */
export function hourOf(date: Date): Hour {
  const h = date.getHours() + date.getMinutes() / 60;
  if (h >= 5.5 && h < 9.5) return "morning";
  if (h >= 9.5 && h < 16) return "day";
  if (h >= 16 && h < 19.5) return "evening";
  return "night";
}

export const sunWay = ([turn, high]: readonly [number, number]): Vector3 =>
  new Vector3(Math.sin(turn) * Math.cos(high), Math.sin(high), Math.cos(turn) * Math.cos(high));

function dome(look: HourLook, radius: number, night: boolean): { mesh: Mesh; time: IUniform<number> } {
  const time: IUniform<number> = { value: 0 };
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uHaze: { value: new Color(look.haze) },
      uZenith: { value: new Color(look.zenith) },
      uCloud: { value: new Color(look.cloud) },
      uShade: { value: new Color(look.cloudShade) },
      uGlow: { value: new Color(look.sun) },
      uSun: { value: sunWay(look.from) },
      uNight: { value: night ? 1 : 0 },
      uTime: time,
    },
    vertexShader: `varying vec3 vWay; void main() { vWay = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWay;
      uniform vec3 uHaze; uniform vec3 uZenith; uniform vec3 uCloud; uniform vec3 uShade; uniform vec3 uGlow; uniform vec3 uSun;
      uniform float uNight; uniform float uTime;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
      }
      float cloudAt(vec2 p) {
        return noise(p) * 0.5 + noise(p * 2.1 + 7.0) * 0.27 + noise(p * 4.7) * 0.15 + noise(p * 9.5 + 3.0) * 0.08;
      }
      void main() {
        vec3 way = normalize(vWay);
        float up = max(way.y, 0.0);
        float sun = max(dot(way, uSun), 0.0);
        float side = max(dot(normalize(way.xz + 1e-5), normalize(uSun.xz)), 0.0);
        vec3 c = mix(uHaze, uZenith, smoothstep(0.0, 0.46, up));
        // The light spreads low over the edge of the world.
        c += uGlow * pow(side, 4.0) * (1.0 - smoothstep(0.0, 0.34, up)) * mix(0.3, 0.1, uNight);
        vec2 p = way.xz / (up + 0.14) * 1.15 + vec2(uTime * 0.004, uTime * 0.0016);
        float body = cloudAt(p);
        // Thinner towards the light: that side of every cloud is lit.
        float ahead = cloudAt(p + normalize(uSun.xz) * 0.16);
        float torn = smoothstep(0.44, 0.66, body) * smoothstep(0.01, 0.12, up);
        float lit = clamp(0.5 + (body - ahead) * 5.0 + sun * 0.35, 0.0, 1.0);
        c = mix(c, mix(uShade, uCloud, lit), torn * 0.82);
        c += uGlow * (pow(sun, 7.0) * 0.14 + pow(sun, 420.0) * (1.0 - torn * 0.8) * mix(4.0, 0.0, uNight));
        // The moon is a disc, not a glare.
        float moon = smoothstep(0.99955, 0.99972, dot(way, uSun)) * uNight;
        c = mix(c, vec3(1.0, 0.97, 0.9), moon * (1.0 - torn * 0.7));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new SphereGeometry(radius, 32, 20), material);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return { mesh, time };
}

function stars(radius: number): Points {
  const position: number[] = [];
  const size: number[] = [];
  let seed = 7;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 700; i++) {
    const [a, y] = [next() * Math.PI * 2, 0.08 + next() * 0.92];
    const r = Math.sqrt(1 - y * y);
    position.push(Math.cos(a) * r * radius, y * radius, Math.sin(a) * r * radius);
    size.push(1 + next() ** 6 * 2.4);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(position, 3));
  g.setAttribute("size", new Float32BufferAttribute(size, 1));
  const points = new Points(
    g,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: `attribute float size; varying float vSize; void main() { vSize = size; gl_PointSize = size * 1.7; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying float vSize; void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(0.85, 0.92, 1.0) * smoothstep(0.5, 0.1, d) * min(1.0, 0.3 * vSize), 1.0); }`,
    }),
  );
  points.renderOrder = -9;
  points.frustumCulled = false;
  return points;
}

export interface Sky {
  look: HourLook;
  hour: Hour;
  sun: DirectionalLight;
  /** The dome follows the eye. */
  follow(eye: Vector3, seconds: number): void;
  dispose(): void;
}

/** Light, haze and clouds of one hour. `reach` is half of the square that gets shadows, metres. */
export function createSky(
  renderer: WebGLRenderer,
  scene: Scene,
  hour: Hour,
  { reach, shadowPixels }: { reach: number; shadowPixels: number },
): Sky {
  const look = hourLooks[hour];
  const night = hour === "night";
  const { mesh, time } = dome(look, 900, night);
  const lights = night ? stars(880) : null;

  // What water, metal and wet roofs reflect: the same clouds.
  const small = new SkyScene();
  small.add(mesh);
  const maker = new PMREMGenerator(renderer);
  const target = maker.fromScene(small, 0.02, 1, 2000);
  maker.dispose();
  const reflection: Texture = target.texture;

  scene.add(mesh);
  if (lights) scene.add(lights);
  scene.background = new Color(look.haze);
  scene.fog = new Fog(look.haze, look.fog[0], look.fog[1]);
  scene.environment = reflection;
  scene.environmentIntensity = look.mirror;
  renderer.toneMappingExposure = look.exposure;

  const sun = new DirectionalLight(look.sun, look.power);
  sun.position.copy(sunWay(look.from)).multiplyScalar(reach * 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowPixels, shadowPixels);
  const eye = sun.shadow.camera;
  eye.left = eye.bottom = -reach;
  eye.right = eye.top = reach;
  eye.near = reach;
  eye.far = reach * 5;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = (reach / shadowPixels) * 2.4;
  // Houses do not move: the shadows are drawn once, and again when something is built.
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  const air = new HemisphereLight(look.skyLight, look.earthLight, look.fill);
  scene.add(sun, sun.target, air);

  return {
    look,
    hour,
    sun,
    follow(at, seconds) {
      mesh.position.copy(at);
      lights?.position.copy(at);
      time.value = seconds;
    },
    dispose() {
      for (const x of [mesh, lights]) {
        if (!x) continue;
        x.geometry.dispose();
        (x.material as ShaderMaterial).dispose();
        x.removeFromParent();
      }
      target.dispose();
      sun.dispose();
      air.dispose();
      scene.remove(sun, sun.target, air);
    },
  };
}
