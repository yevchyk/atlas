import { type IUniform, Vector4 } from "three";

/** Squads that must stay in sight: whatever hides them from the camera is cut open. */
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

// A clean cut with a dark rim, as in a drawing of a house without its roof: men are seen as well as in the open.
// No sorting and no blending, cheap on a phone. Samples soften the edge; the material needs `alphaToCoverage`.
const holes = (open: string, rim: boolean) => /* glsl */ `
{
  float deep = ${open};
  float soft = max(fwidth(deep), 0.001);
  float keep = 1.0 - smoothstep(-soft, soft, deep);
  if (keep < (uSamples > 1.0 ? 0.02 : 0.5)) discard;
  if (uSamples > 1.0) diffuseColor.a *= keep;
  ${rim ? "diffuseColor.rgb *= 1.0 - 0.74 * smoothstep(-0.6, -0.15, deep);" : ""}
}`;

/** For walls and roofs: their faces are large, so every pixel is asked. */
export function openWalls(shader: Shader): void {
  shader.uniforms.uSpots = seeThrough.spots;
  shader.uniforms.uSamples = seeThrough.samples;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vPlace;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlace = (modelMatrix * vec4(position, 1.0)).xyz;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\nuniform float uSamples;\nvarying vec3 vPlace;${openness}`)
    .replace(
      "#include <clipping_planes_fragment>",
      `#include <clipping_planes_fragment>${holes("openAt(vPlace)", true)}`,
    );
}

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
      `if (diffuseColor.a < alphaTest) discard;\ndiffuseColor.a = 1.0;${holes("vOpen", false)}`,
    );
}
