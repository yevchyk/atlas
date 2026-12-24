import {
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  type InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type MeshStandardMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { createTrees, type Place } from "../battle3d/trees";

/** Pictures of the same three trees: two sides of each, side by side. */
const kinds = ["oak", "poplar", "spruce"] as const;
const cells = kinds.length * 2;
/** Metres one picture shows: across and up. */
const [wide, tall] = [9, 14];

const autumn = ["#6f7f3c", "#5f7238", "#7c8440", "#8c7f38", "#a9772f", "#b5652c", "#99502a", "#5a6b36"];
const evergreen = ["#3f5638", "#47603c", "#384e36"];

/** Draws the real trees once from the side; far away nobody can tell the picture from the tree. */
async function takePictures(renderer: WebGLRenderer): Promise<WebGLRenderTarget> {
  const [w, h] = [128, 200];
  const target = new WebGLRenderTarget(w * cells, h, {
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
  });
  target.texture.anisotropy = 2;
  const eye = new OrthographicCamera(-wide / 2, wide / 2, tall - 0.4, -0.4, 0.1, 60);
  const before = { target: renderer.getRenderTarget(), clear: renderer.getClearColor(new Color()) };
  const alpha = renderer.getClearAlpha();
  const auto = renderer.autoClear;
  const view = renderer.getViewport(new Vector4());
  renderer.setRenderTarget(target);
  renderer.setClearColor("#6a6a62", 0);
  renderer.clear();
  renderer.autoClear = false;
  for (const [i, kind] of kinds.entries()) {
    const trees = await createTrees([{ kind, x: 0, z: 0, scale: 1 }]);
    const flat: MeshBasicMaterial[] = [];
    for (const mesh of trees.group.children as InstancedMesh[]) {
      const from = mesh.material as MeshStandardMaterial;
      const m = new MeshBasicMaterial({ map: from.map, vertexColors: true, alphaTest: from.alphaTest });
      m.side = DoubleSide;
      m.fog = false;
      mesh.material = m;
      flat.push(m);
      if (mesh.instanceColor) mesh.setColorAt(0, new Color(1, 1, 1));
    }
    const stage = new Scene();
    stage.add(trees.group);
    for (const side of [0, 1]) {
      eye.position.set(side ? 30 : 0, 0, side ? 0 : 30);
      eye.lookAt(0, 0, 0);
      target.viewport.set((i * 2 + side) * w, 0, w, h);
      renderer.setRenderTarget(target);
      renderer.render(stage, eye);
    }
    for (const m of flat) m.dispose();
    trees.dispose();
  }
  target.viewport.set(0, 0, w * cells, h);
  renderer.autoClear = auto;
  renderer.setRenderTarget(before.target);
  renderer.setClearColor(before.clear, alpha);
  renderer.setViewport(view);
  return target;
}

export interface Forest {
  mesh: Mesh;
  dispose(): void;
}

/** A forest of pictures that turn to the eye: two triangles for a tree. */
export async function createForest(renderer: WebGLRenderer, places: readonly Place[]): Promise<Forest> {
  const target = await takePictures(renderer);
  const geometry = new InstancedBufferGeometry();
  const plane = new PlaneGeometry(1, 1);
  geometry.index = plane.index;
  geometry.setAttribute("position", plane.getAttribute("position"));
  geometry.setAttribute("normal", plane.getAttribute("normal"));
  geometry.setAttribute("uv", plane.getAttribute("uv"));
  const root = new Float32Array(places.length * 4);
  const look = new Float32Array(places.length * 4);
  const tint = new Color();
  places.forEach((p, i) => {
    root.set([p.x, p.y ?? 0, p.z, p.scale], i * 4);
    const list = p.kind === "spruce" ? evergreen : autumn;
    tint
      .set(list[(i * 5 + Math.floor(Math.abs(p.x))) % list.length] as string)
      // After the rain the woods are quiet: the evening sun over them is red enough.
      .offsetHSL(0.012, -0.17, 0)
      .multiplyScalar(1.35 + ((i * 13) % 10) / 28);
    look.set([kinds.indexOf(p.kind) * 2 + (i % 2), tint.r, tint.g, tint.b], i * 4);
  });
  geometry.setAttribute("aRoot", new InstancedBufferAttribute(root, 4));
  geometry.setAttribute("aLook", new InstancedBufferAttribute(look, 4));
  geometry.instanceCount = places.length;

  const material = new MeshLambertMaterial({ map: target.texture, alphaTest: 0.36 });
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 aRoot;\nattribute vec4 aLook;\nvarying vec3 vTint;\nvarying float vStem;",
      )
      .replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>\nvMapUv = vec2((aLook.x + uv.x) / ${cells.toFixed(1)}, uv.y);\nvTint = aLook.yzw;\nvStem = aLook.x > ${kinds.indexOf("spruce") * 2 - 0.5} ? 0.03 : 0.14;`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        /* glsl */ `
        vec3 toEye = normalize(cameraPosition - aRoot.xyz);
        vec3 aside = normalize(vec3(toEye.z, 0.0, -toEye.x));
        vec3 upright = normalize(mix(vec3(0.0, 1.0, 0.0), cross(toEye, aside), 0.45));
        vec3 objectNormal = normalize(aside * position.x * 1.7 + upright * (position.y * 1.2 + 0.35) + toEye * 0.55);`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = aRoot.xyz + (aside * position.x * ${wide.toFixed(1)} + upright * ((position.y + 0.5) * ${tall.toFixed(1)} - 0.4)) * aRoot.w;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTint;\nvarying float vStem;")
      .replace(
        "#include <map_fragment>",
        /* glsl */ `
        vec4 leaf = texture2D(map, vMapUv);
        // Small pictures lose their thin edges; give the crown its body back.
        float blur = length(fwidth(vMapUv * vec2(768.0, 200.0)));
        leaf.a *= 1.0 + clamp(blur * 0.22, 0.0, 0.8);
        // The colour of autumn lies on the leaves; the trunk under them stays wood.
        vec3 dye = mix(vec3(0.42, 0.44, 0.46), vTint, smoothstep(vStem, vStem + 0.1, vMapUv.y));
        diffuseColor = vec4(leaf.rgb * dye, leaf.a);`,
      );
  };
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return {
    mesh,
    dispose() {
      geometry.dispose();
      plane.dispose();
      material.dispose();
      target.dispose();
      mesh.removeFromParent();
    },
  };
}
