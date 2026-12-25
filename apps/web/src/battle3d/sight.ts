import { type IUniform, Vector4 } from "three";
import { LOW, WHOLE } from "./cutaway";

/** Squads that must stay in sight: crowns of trees grow thin over them. Houses are opened by `Cutaway`. */
export const seeThrough = {
  spots: { value: Array.from({ length: 14 }, () => new Vector4(0, 0, 0, 0)) },
  /** Samples of every pixel; without them the edge of a cut is not smoothed. */
  samples: { value: 0 },
};

interface Shader {
  uniforms: Record<string, IUniform>;
  vertexShader: string;
  fragmentShader: string;
}

const openness = /* glsl */ `
uniform vec4 uSpots[14];
/** How deep a place lies inside the opening between the eye and a squad, metres; under 0 it is outside. */
float openAt(vec3 place) {
  float deep = -9.0;
  for (int i = 0; i < 14; i++) {
    vec4 s = uSpots[i];
    if (s.w <= 0.0) continue;
    vec3 way = s.xyz - cameraPosition;
    float t = dot(place - cameraPosition, way) / dot(way, way);
    if (t > 0.985) continue;
    deep = max(deep, s.w - length(place - cameraPosition - way * t));
  }
  // An uneven edge that stays where it is on the wall, however the eye moves; the foot of the wall is left standing.
  float torn = 0.32 * sin(place.x * 1.9 + place.y * 1.3) * sin(place.z * 2.3 - place.y * 0.9);
  return min(deep + torn, place.y - 1.2);
}`;

// No sorting and no blending, cheap on a phone. Samples soften the edge; the material needs `alphaToCoverage`.
const cut = (deep: string) => /* glsl */ `
{
  float soft = max(fwidth(${deep}), 0.001);
  float keep = 1.0 - smoothstep(-soft, soft, ${deep});
  if (keep < (uSamples > 1.0 ? 0.02 : 0.5)) discard;
  if (uSamples > 1.0) diffuseColor.a *= keep;
}`;

/**
 * For walls and roofs of a town: a house in the way is cut across at the height its `Cutaway` says, cleanly and
 * whole, as on a plan, or it sinks to its last windows. A thin dark line marks the cut and the foot of the wall.
 */
export const cutHouses =
  (cuts: IUniform) =>
  (shader: Shader): void => {
    shader.uniforms.uCuts = cuts;
    shader.uniforms.uSamples = seeThrough.samples;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform highp sampler2D uCuts;\nattribute vec2 house;\nvarying float vAbove;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vec4 room = house.x > 0.5 ? texelFetch(uCuts, ivec2(int(house.x + 0.5) - 1, 0), 0) : vec4(${WHOLE.toFixed(1)}, 0.0, 0.0, 1.0);
float cutAt = room.r;
if (house.y > 0.5) transformed.y = cutAt < ${(WHOLE - 1).toFixed(1)} ? cutAt : 0.0;
vAbove = house.y > 1.5 ? -1.0 : transformed.y - cutAt - (house.y > 0.5 ? 0.01 : 0.0);
if (room.g > 0.0) {
  float over = transformed.y - room.b;
  transformed.y = mix(transformed.y, ${LOW.toFixed(1)} + over * (over > 0.0 ? room.a : 1.0), room.g);
  vAbove = -transformed.y;
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uSamples;\nvarying float vAbove;")
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>${cut("vAbove")}
diffuseColor.rgb *= 1.0 - 0.6 * smoothstep(-0.2, -0.05, vAbove);`,
      );
  };

/** For crowns of trees: leaves are small and lie in many layers, so only their corners are asked. */
export function openLeaves(shader: Shader): void {
  shader.uniforms.uSpots = seeThrough.spots;
  shader.uniforms.uSamples = seeThrough.samples;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\nvarying float vOpen;${openness}`)
    .replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nvOpen = openAt((modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz);",
    );
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nuniform float uSamples;\nvarying float vOpen;")
    // The edge of a leaf stays sharp: only then the leaf as a whole grows thin.
    .replace(
      "#include <alphatest_fragment>",
      `if (diffuseColor.a < alphaTest) discard;\ndiffuseColor.a = 1.0;${cut("vOpen")}`,
    );
}
