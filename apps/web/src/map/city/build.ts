import {
  BufferAttribute,
  type BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NotEqualStencilFunc,
  RepeatWrapping,
  ReplaceStencilOp,
  SRGBColorSpace,
  type Texture,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Shape, type Vec } from "../../battle3d/shape";
import { surface } from "../../battle3d/tiles";
import type { Block, Flat, Lot } from "./houses";

/** The sun stands to the north-west and low, like on the battlefield: shadows fall to the lower right. */
export const sunFrom: Vec = [-0.62, 0.72, -0.34];
/** Metres of shadow for a metre of height. */
const reach: Flat = [0.62 / 0.72, 0.34 / 0.72];

/** One picture of a wall is four windows wide and two floors high. */
const BAY = 3;
const FLOOR = 3.1;

interface Stock {
  wall: Shape;
  red: Shape;
  slate: Shape;
  stone: Shape;
  shade: Shape;
}

/** Everything that stands: walls, roofs, chimneys, spires and their shadows on the ground. */
export async function buildHouses(blocks: readonly Block[]): Promise<Group> {
  const s: Stock = {
    wall: new Shape(),
    red: new Shape(),
    slate: new Shape(),
    stone: new Shape(),
    shade: new Shape(),
  };
  for (const [i, block] of blocks.entries()) {
    // A thousand houses at once would freeze the map under the finger.
    if (i % 90 === 89) await new Promise((done) => setTimeout(done));
    for (const lot of block.lots) house(s, lot);
    for (const t of block.spires) spire(s, t.x, t.y, t.r, t.wall, t.cone);
  }
  const group = new Group();
  const shade = new Mesh(s.shade.build(), shadeMaterial());
  shade.renderOrder = 1;
  group.add(shade);
  const add = (shape: Shape, material: Material) => {
    if (shape.triangles === 0) return material.dispose();
    const mesh = new Mesh(shape.build(), material);
    mesh.renderOrder = 2;
    group.add(mesh);
  };
  const [red, slate] = await Promise.all([surface("roof-tiles-red"), surface("roof-slate-blue")]);
  add(
    s.wall,
    new MeshLambertMaterial({
      vertexColors: true,
      map: walls().face,
      emissive: "#ffb45a",
      emissiveMap: walls().light,
      emissiveIntensity: 0.9,
    }),
  );
  add(s.red, new MeshLambertMaterial({ vertexColors: true, map: tiled(red) }));
  add(s.slate, new MeshLambertMaterial({ vertexColors: true, map: tiled(slate) }));
  add(s.stone, new MeshLambertMaterial({ vertexColors: true }));
  return group;
}

/** Metres that one picture of tiles covers. */
const TILES = 4;
const copies = new Map<Texture, Texture>();
function tiled(t: Texture): Texture {
  const known = copies.get(t);
  if (known) return known;
  const copy = t.clone();
  copy.repeat.set(1 / TILES, 1 / TILES);
  copies.set(t, copy);
  return copy;
}

function house(s: Stock, l: Lot): void {
  const at = (along: number, across: number, y: number): Vec => [
    l.x + l.dx * along - l.dy * across,
    y,
    l.y + l.dy * along + l.dx * across,
  ];
  const side = (p: Vec, q: Vec, seed: number) => {
    const long = Math.hypot(q[0] - p[0], q[2] - p[2]);
    const u = (seed % 4) / 4;
    s.wall.picture(
      p,
      q,
      [q[0], l.wall, q[2]],
      [p[0], l.wall, p[2]],
      [u, 0, u + Math.max(1, Math.round(long / BAY)) / 4, Math.max(1, Math.round(l.wall / FLOOR)) / 2],
    );
  };
  const [a, b] = [l.a, l.b];
  const seed = Math.abs(Math.round(l.x * 13 + l.y * 7));
  s.wall.dye(l.wash);
  side(at(-a, b, 0), at(a, b, 0), seed);
  side(at(a, -b, 0), at(-a, -b, 0), seed + 1);
  side(at(a, b, 0), at(a, -b, 0), seed + 2);
  side(at(-a, -b, 0), at(-a, b, 0), seed + 3);

  const roof = l.tiles === "red" ? s.red : s.slate;
  const [ea, eb] = [a + (l.hip ? 0.5 : 0.12), b + 0.5];
  const low = l.wall - 0.5 * (l.roof / b);
  const top = l.wall + l.roof;
  const ridge = l.hip ? Math.max(0.2, a - b * 0.8) : a + 0.12;
  roof.dye("#ffffff", l.tone);
  roof.face([at(-ea, eb, low), at(ea, eb, low), at(ridge, 0, top), at(-ridge, 0, top)], [0.78, 0.78, 1.08, 1.08]);
  roof.face([at(ea, -eb, low), at(-ea, -eb, low), at(-ridge, 0, top), at(ridge, 0, top)], [0.78, 0.78, 1.08, 1.08]);
  if (l.hip) {
    roof.face([at(ea, eb, low), at(ea, -eb, low), at(ridge, 0, top)], [0.78, 0.78, 1.08]);
    roof.face([at(-ea, -eb, low), at(-ea, eb, low), at(-ridge, 0, top)], [0.78, 0.78, 1.08]);
  } else {
    s.stone.dye(l.wash, 0.82);
    s.stone.face([at(a, b, l.wall), at(a, -b, l.wall), at(a, 0, top - 0.05)]);
    s.stone.face([at(-a, -b, l.wall), at(-a, b, l.wall), at(-a, 0, top - 0.05)]);
  }
  if (b > 2.6) {
    const [x, , z] = at(((seed % 7) / 7 - 0.5) * a, b * 0.3 * (seed % 2 ? 1 : -1), 0);
    s.stone.dye("#8d6f60").box(x, top - l.roof * 0.5, z, 0.9, l.roof * 0.5 + 1.1, 0.8, Math.atan2(-l.dy, l.dx));
  }
  shadow(s.shade, [at(-a, b, 0), at(a, b, 0), at(a, -b, 0), at(-a, -b, 0)], l.wall + l.roof * 0.45);
}

function spire(s: Stock, x: number, y: number, r: number, wall: number, cone: number): void {
  s.stone.dye("#c6b9a1").turned(
    x,
    0,
    y,
    [
      [r, 0],
      [r, wall - 0.6],
      [r * 1.18, wall],
    ],
    8,
  );
  s.slate.dye("#ffffff").turned(
    x,
    wall - 0.1,
    y,
    [
      [r * 1.4, 0],
      [r * 0.62, cone * 0.45],
      [0.05, cone],
    ],
    8,
  );
  s.stone.dye("#e0b45c").turned(
    x,
    wall + cone - 0.3,
    y,
    [
      [0.3, 0],
      [0.4, 0.5],
      [0.05, 1.8],
    ],
    5,
  );
  const k = r * 0.9;
  shadow(
    s.shade,
    [
      [x - k, 0, y + k],
      [x + k, 0, y + k],
      [x + k, 0, y - k],
      [x - k, 0, y - k],
    ],
    wall + cone * 0.5,
  );
}

/** The dark a box throws on the ground: its foot, the foot moved by the sun, and what lies between. */
function shadow(shade: Shape, foot: readonly Vec[], high: number): void {
  const [sx, sz] = [reach[0] * high, reach[1] * high];
  const y = 0.05;
  const far = foot.map(([x, , z]): Vec => [x + sx, y, z + sz]);
  const near = foot.map(([x, , z]): Vec => [x, y, z]);
  shade.face(far).face(near);
  near.forEach((p, i) => {
    const j = (i + 1) % near.length;
    shade.face([p, near[j] as Vec, far[j] as Vec, far[i] as Vec]);
  });
}

/** Overlapping shadows must not grow darker: every pixel takes the dark once. */
function shadeMaterial(): Material {
  return new MeshBasicMaterial({
    color: "#12201d",
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    side: 2,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: NotEqualStencilFunc,
    stencilZPass: ReplaceStencilOp,
  });
}

let wallPictures: { face: Texture; light: Texture } | null = null;
/** Plaster with windows, some of them lit: four windows by two floors. */
function walls(): { face: Texture; light: Texture } {
  if (wallPictures) return wallPictures;
  const [w, h] = [96, 100];
  const canvases = [0, 1].map(() => {
    const canvas = document.createElement("canvas");
    canvas.width = w * 4;
    canvas.height = h * 2;
    return canvas;
  });
  const [face, light] = canvases.map((c) => c.getContext("2d")) as [CanvasRenderingContext2D, CanvasRenderingContext2D];
  face.fillStyle = "#f2efe8";
  face.fillRect(0, 0, w * 4, h * 2);
  // Stains of old plaster.
  for (let i = 0; i < 260; i++) {
    face.fillStyle = i % 3 ? "rgb(90 78 60 / 5%)" : "rgb(255 255 255 / 9%)";
    face.fillRect((i * 97) % (w * 4), (i * 53) % (h * 2), 8 + ((i * 31) % 46), 5 + ((i * 17) % 26));
  }
  light.fillStyle = "#000";
  light.fillRect(0, 0, w * 4, h * 2);
  for (let i = 0; i < 4; i++) {
    for (let k = 0; k < 2; k++) {
      const [x, y] = [i * w + 30, k * h + 26];
      const lit = i === 2 && k === 1;
      face.fillStyle = "#8a7f6c";
      face.fillRect(x - 6, y - 7, 48, 66);
      face.fillStyle = "#4b382a";
      face.fillRect(x - 1, y - 1, 38, 54);
      face.fillStyle = lit ? "#f2c67c" : "#33434c";
      const panes = [
        [x + 3, y + 3, 14, 20],
        [x + 20, y + 3, 14, 20],
        [x + 3, y + 27, 14, 22],
        [x + 20, y + 27, 14, 22],
      ] as const;
      light.fillStyle = "#ffb45a";
      for (const p of panes) {
        const [px, py, pw, ph] = p;
        face.fillRect(px, py, pw, ph);
        if (lit) light.fillRect(px, py, pw, ph);
      }
      face.fillStyle = "#c9bda5";
      face.fillRect(x - 9, y + 57, 54, 5);
    }
    // A ledge between the floors.
    face.fillStyle = "rgb(60 50 38 / 26%)";
    face.fillRect(i * w, h - 4, w, 4);
  }
  const [a, b] = canvases.map((canvas) => {
    const t = new CanvasTexture(canvas);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  });
  wallPictures = { face: a as Texture, light: b as Texture };
  return wallPictures;
}

/** After the rain in early autumn: mostly dark green, here and there rust. */
const leaves = ["#46562f", "#3c4d2e", "#55602f", "#4a5a38", "#6d6a30", "#7d6530", "#38482f"];

/** Trees of one place, all in one draw. */
export function buildTrees(places: readonly Flat[]): Group {
  const group = new Group();
  if (places.length === 0) return group;
  const crown = treeShape();
  const mesh = new InstancedMesh(crown, new MeshLambertMaterial({ vertexColors: true }), places.length);
  const shade = new InstancedMesh(new IcosahedronGeometry(1, 1), shadeMaterial(), places.length);
  const [m, flat, tint] = [new Matrix4(), new Matrix4(), new Color()];
  places.forEach(([x, y], i) => {
    const h = Math.abs(Math.round(x * 31 + y * 57));
    const size = 0.75 + ((h % 100) / 100) * 0.65;
    m.makeRotationY(h % 6).scale({ x: size, y: size * (0.9 + ((h >> 3) % 10) / 40), z: size } as never);
    m.setPosition(x, 0, y);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, tint.set(leaves[h % leaves.length] as string));
    flat.makeScale(3.6 * size, 0.01, 2.7 * size);
    flat.setPosition(x + 4 * size, 0.06, y + 2.2 * size);
    shade.setMatrixAt(i, flat);
  });
  mesh.frustumCulled = shade.frustumCulled = false;
  shade.renderOrder = 1;
  mesh.renderOrder = 2;
  group.add(shade, mesh);
  return group;
}

/** A trunk under three lumps of leaves; the lumps are lighter on top. */
function treeShape(): BufferGeometry {
  const lumps = [
    [0, 4.6, 0, 2.9],
    [1.6, 3.6, 0.8, 2],
    [-1.4, 3.9, -0.9, 2.1],
  ] as const;
  const parts = lumps.map(([x, y, z, r]) => {
    const ball = new IcosahedronGeometry(r, 1);
    const p = ball.getAttribute("position");
    const color = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const [px, py, pz] = [p.getX(i), p.getY(i), p.getZ(i)];
      // Lumpy, not a ball; the same corner moves the same way in every face.
      const k = 1 + 0.14 * Math.sin(px * 3.1 + py * 5.3 + pz * 4.1);
      p.setXYZ(i, px * k + x, py * k * 0.92 + y, pz * k + z);
      color.fill(0.62 + 0.5 * ((py / r + 1) / 2), i * 3, i * 3 + 3);
    }
    ball.setAttribute("color", new BufferAttribute(color, 3));
    ball.deleteAttribute("uv");
    return ball;
  });
  const trunk = new Shape().dye("#6b5a48").box(0, 0, 0, 0.6, 3, 0.6).build().toNonIndexed();
  trunk.deleteAttribute("uv");
  const all = mergeGeometries([...parts, trunk]);
  for (const part of [...parts, trunk]) part.dispose();
  all.computeBoundingSphere();
  return all;
}

export function throwAway(group: Group): void {
  group.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.geometry.dispose();
    for (const m of [o.material].flat() as Material[]) m.dispose();
    if (o instanceof InstancedMesh) o.dispose();
  });
  group.removeFromParent();
}
