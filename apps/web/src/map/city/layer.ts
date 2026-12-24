import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from "maplibre-gl";
import { MercatorCoordinate } from "maplibre-gl";
import { Camera, DirectionalLight, Group, HemisphereLight, Matrix4, Scene, WebGLRenderer } from "three";
import { buildHouses, buildTrees, sunFrom, throwAway } from "./build";
import { type Block, type Flat, raise, sow } from "./houses";

/** Metres around the middle of the screen that stand up; the rest stays drawn on the ground in the mist. */
const REACH = 620;
/** The city is built anew when the eye has moved this far from the middle of the built part. */
const MOVED = 240;
const MIN_ZOOM = 14.6;
const SOURCE = "openmaptiles";
const MOST_HOUSES = 1500;
const MOST_TREES = 1400;

type Ring = Array<[number, number]>;
interface Outline {
  ring: Flat[];
  height: number;
}

/** Houses with roofs, trees and shadows over the drawn map, from the outlines the map already has. */
export function addCity(map: MapLibreMap, before?: string): () => void {
  const scene = new Scene();
  const camera = new Camera();
  const sky = new HemisphereLight("#c3d2da", "#7a705a", 2.7);
  const sun = new DirectionalLight("#ffdca8", 5.4);
  sun.position.set(...sunFrom);
  scene.add(sky, sun);
  let renderer: WebGLRenderer | null = null;
  let city: Group | null = null;
  let middle: { lng: number; lat: number; world: Matrix4; metre: number } | null = null;
  let busy = false;
  let gone = false;

  const layer: CustomLayerInterface = {
    id: "city",
    type: "custom",
    renderingMode: "3d",
    onAdd(_, gl) {
      renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true });
      renderer.autoClear = false;
    },
    render(gl, args: CustomRenderMethodInput) {
      if (!renderer || !city || !middle || map.getZoom() < MIN_ZOOM) return;
      camera.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]);
      camera.projectionMatrix.multiply(middle.world);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      renderer.resetState();
      // The stencil belongs to the map's tiles; it lays it out anew after a layer of ours.
      gl.clearStencil(0);
      gl.stencilMask(0xff);
      gl.clear(gl.STENCIL_BUFFER_BIT);
      renderer.render(scene, camera);
      renderer.resetState();
    },
  };

  const rebuild = async () => {
    if (gone || busy || map.getZoom() < MIN_ZOOM) return;
    const c = map.getCenter();
    const at = MercatorCoordinate.fromLngLat(c, 0);
    const metre = at.meterInMercatorCoordinateUnits();
    if (middle && city) {
      const old = MercatorCoordinate.fromLngLat(middle, 0);
      if (Math.hypot(old.x - at.x, old.y - at.y) / metre < MOVED) return;
    }
    const flat = (ring: Ring): Flat[] =>
      ring.map(([lng, lat]) => {
        const p = MercatorCoordinate.fromLngLat({ lng, lat }, 0);
        return [(p.x - at.x) / metre, (p.y - at.y) / metre] as const;
      });
    const blocks = houses(map, flat);
    const trees = woods(map, flat);
    if (blocks.length === 0 && trees.length === 0) return;
    busy = true;
    const next = new Group();
    try {
      next.add(await buildHouses(blocks), buildTrees(trees));
    } finally {
      busy = false;
    }
    // The map was closed while the roofs were being laid.
    if (gone) return throwAway(next);
    if (city) throwAway(city);
    city = next;
    scene.add(city);
    const world = new Matrix4().set(metre, 0, 0, at.x, 0, 0, metre, at.y, 0, metre, 0, 0, 0, 0, 0, 1);
    middle = { lng: c.lng, lat: c.lat, metre, world };
    map.triggerRepaint();
  };

  map.addLayer(layer, before);
  const later = () => void rebuild().catch((error: unknown) => console.warn("city failed", error));
  map.on("idle", later);
  later();
  return () => {
    gone = true;
    map.off("idle", later);
    if (city) throwAway(city);
    if (map.getLayer("city")) map.removeLayer("city");
  };
}

const near = (ring: readonly Flat[]) => ring.some(([x, y]) => Math.hypot(x, y) < REACH);

/** Outer rings of whatever shapes one kind of thing has on the loaded tiles. */
function* rings(map: MapLibreMap, sourceLayer: string, wanted: (p: Record<string, unknown>) => boolean) {
  for (const f of map.querySourceFeatures(SOURCE, { sourceLayer })) {
    if (!wanted(f.properties)) continue;
    const g = f.geometry;
    if (g.type === "Polygon") yield { ring: g.coordinates[0] as Ring, properties: f.properties };
    if (g.type === "MultiPolygon")
      for (const part of g.coordinates) yield { ring: part[0] as Ring, properties: f.properties };
  }
}

function houses(map: MapLibreMap, flat: (ring: Ring) => Flat[]): Block[] {
  const seen = new Set<string>();
  const found: Array<Outline & { away: number }> = [];
  for (const { ring, properties } of rings(map, "building", (p) => !p.hide_3d)) {
    const outline = flat(ring);
    if (!near(outline)) continue;
    const [x, y] = middleOf(outline);
    // Tiles overlap a little, so a house on the edge comes twice.
    const key = `${Math.round(x / 3)}:${Math.round(y / 3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ ring: outline, height: Number(properties.render_height) || 6, away: Math.hypot(x, y) });
  }
  found.sort((a, b) => a.away - b.away);
  return found.slice(0, MOST_HOUSES).map((o) => raise(o.ring, o.height));
}

function woods(map: MapLibreMap, flat: (ring: Ring) => Flat[]): Flat[] {
  const out: Flat[] = [];
  const plant = (layer: string, wanted: (p: Record<string, unknown>) => boolean, metres: number) => {
    for (const { ring } of rings(map, layer, wanted)) {
      if (out.length >= MOST_TREES) return;
      const outline = flat(ring);
      if (!outline.length) continue;
      for (const p of sow(clip(outline), metres, MOST_TREES - out.length)) {
        if (Math.hypot(p[0], p[1]) < REACH) out.push(p);
      }
    }
  };
  plant("landcover", (p) => p.class === "wood", 11);
  plant("landcover", (p) => p.class === "grass" && p.subclass !== "farmland", 24);
  return out;
}

const middleOf = (ring: readonly Flat[]): Flat => [
  ring.reduce((s, p) => s + p[0], 0) / ring.length,
  ring.reduce((s, p) => s + p[1], 0) / ring.length,
];

/** A wood can be kilometres wide: only its part near the eye is sown. */
function clip(ring: readonly Flat[]): Flat[] {
  let points = [...ring];
  for (const [axis, sign] of [
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
  ] as const) {
    const inside = (p: Flat) => p[axis] * sign <= REACH;
    const next: Flat[] = [];
    points.forEach((p, i) => {
      const q = points[(i + 1) % points.length] as Flat;
      if (inside(p)) next.push(p);
      if (inside(p) !== inside(q)) {
        const t = (REACH * sign - p[axis]) / (q[axis] - p[axis]);
        next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    });
    points = next;
    if (points.length === 0) return [];
  }
  return points;
}
