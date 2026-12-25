import {
  BackSide,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Fog,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  Vector3,
  type WebGLRenderer,
} from "three";

/** The light of the whole game: an hour after the rain, a low sun under torn clouds. */
export const mood = {
  zenith: "#6f8799",
  horizon: "#d9cfba",
  earth: "#4b4535",
  sun: "#ffdcae",
  haze: "#aeb2a8",
  /** Where the sun stands, as seen from the field. */
  sunFrom: new Vector3(-0.62, 0.72, -0.34).normalize(),
} as const;

/** The sky over the field: it meets the haze at the edge of the world, and glows where the sun stands. */
function skyDome(radius: number): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uHaze: { value: new Color(mood.haze) },
      uZenith: { value: new Color("#4f6b80") },
      uGlow: { value: new Color("#ffd9a0") },
      uSun: { value: mood.sunFrom },
    },
    vertexShader: `varying vec3 vWay; void main() { vWay = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWay;
      uniform vec3 uHaze; uniform vec3 uZenith; uniform vec3 uGlow; uniform vec3 uSun;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
      }
      void main() {
        vec3 way = normalize(vWay);
        float up = max(way.y, 0.0);
        vec3 c = mix(uHaze, uZenith, smoothstep(0.02, 0.5, up));
        vec2 p = way.xz / (up + 0.16) * 1.3;
        float cloud = noise(p) * 0.55 + noise(p * 2.3 + 7.0) * 0.3 + noise(p * 5.1) * 0.15;
        float torn = smoothstep(0.42, 0.72, cloud) * smoothstep(0.015, 0.14, up);
        float sun = max(dot(way, uSun), 0.0);
        c = mix(c, mix(vec3(0.36, 0.39, 0.42), vec3(0.93, 0.86, 0.76), smoothstep(0.5, 0.8, cloud) * 0.6 + sun * 0.4), torn * 0.75);
        c += uGlow * (pow(sun, 6.0) * 0.16 + pow(max(dot(normalize(way.xz + 1e-5), normalize(uSun.xz)), 0.0), 5.0) * 0.2 * (1.0 - smoothstep(0.0, 0.3, up)));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new Mesh(new SphereGeometry(radius, 24, 12), material);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  return dome;
}

function skySphere(radius: number): Mesh {
  const geometry = new SphereGeometry(radius, 32, 24);
  const position = geometry.getAttribute("position");
  const colors: number[] = [];
  const [zenith, horizon, earth] = [new Color(mood.zenith), new Color(mood.horizon), new Color(mood.earth)];
  const c = new Color();
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i) / radius;
    if (y < 0) c.copy(horizon).lerp(earth, Math.min(1, -y * 5));
    else c.copy(horizon).lerp(zenith, Math.min(1, y * 1.9) ** 0.7);
    colors.push(c.r, c.g, c.b);
  }
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  return new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false }));
}

/** What metal and puddles reflect. */
export function skyReflection(renderer: WebGLRenderer): Texture {
  const scene = new Scene();
  const sky = skySphere(10);
  scene.add(sky);
  const sun = new Mesh(new SphereGeometry(1.1), new MeshBasicMaterial({ color: new Color(16, 13, 9) }));
  sun.position.copy(mood.sunFrom).multiplyScalar(8);
  scene.add(sun);
  const maker = new PMREMGenerator(renderer);
  const texture = maker.fromScene(scene, 0.03).texture;
  maker.dispose();
  for (const m of [sky, sun]) {
    m.geometry.dispose();
    (m.material as MeshBasicMaterial).dispose();
  }
  return texture;
}

export interface Daylight {
  sun: DirectionalLight;
  sky: HemisphereLight;
  reflection: Texture;
  dispose(): void;
}

/**
 * Lights a scene. `reach` is half the side of the square that gets shadows, metres;
 * `still` bakes them once: a city does not move, and phones save a whole pass.
 */
export function daylight(
  renderer: WebGLRenderer,
  scene: Scene,
  { reach, shadowPixels, still = false }: { reach: number; shadowPixels: number; still?: boolean },
): Daylight {
  const reflection = skyReflection(renderer);
  scene.environment = reflection;
  scene.environmentIntensity = 0.62;
  const sun = new DirectionalLight(mood.sun, 3.4);
  sun.position.copy(mood.sunFrom).multiplyScalar(reach * 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowPixels, shadowPixels);
  const eye = sun.shadow.camera;
  eye.left = eye.bottom = -reach * 1.05;
  eye.right = eye.top = reach * 1.05;
  eye.near = reach * 1.2;
  eye.far = reach * 4.8;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = (reach / shadowPixels) * 2.6;
  if (still) {
    sun.shadow.autoUpdate = false;
    sun.shadow.needsUpdate = true;
  }
  const sky = new HemisphereLight("#a9bfd0", "#575040", 0.75);
  scene.add(sun, sun.target, sky);
  return {
    sun,
    sky,
    reflection,
    dispose() {
      sun.dispose();
      sky.dispose();
      reflection.dispose();
      scene.remove(sun, sun.target, sky);
    },
  };
}

/** Haze that eats the edge of the world. */
export function haze(scene: Scene, near: number, far: number): void {
  scene.background = new Color(mood.haze);
  scene.fog = new Fog(mood.haze, near, far);
}

/** Half the side of the square that gets shadows, metres, and how finely they are drawn. */
export interface Reach {
  reach: number;
  shadowPixels: number;
}

/** What hangs over a field: light, haze and clouds. */
export interface FieldSky {
  sun: DirectionalLight;
  /** The dome goes with the eye. */
  follow(eye: Vector3, seconds: number): void;
  dispose(): void;
}

/** The sky of a day on the field. */
export function daySky(renderer: WebGLRenderer, scene: Scene, reach: Reach): FieldSky {
  renderer.toneMappingExposure = 1.2;
  haze(scene, 170, 430);
  const light = daylight(renderer, scene, { ...reach, still: true });
  const dome = skyDome(800);
  scene.add(dome);
  return {
    sun: light.sun,
    follow: (eye) => dome.position.copy(eye),
    dispose() {
      dome.geometry.dispose();
      (dome.material as ShaderMaterial).dispose();
      light.dispose();
    },
  };
}
