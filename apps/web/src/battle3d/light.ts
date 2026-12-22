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
