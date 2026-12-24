import { type IUniform, Vector4 } from "three";

/** Squads that must stay in sight: whatever hides them from the camera turns into a thin mesh. */
export const seeThrough = {
  spots: { value: Array.from({ length: 14 }, () => new Vector4(0, 0, 0, 0)) },
  /** Samples of every pixel; without them glass is made of holes alone. */
  samples: { value: 0 },
};

interface Shader {
  uniforms: Record<string, IUniform>;
  vertexShader: string;
  fragmentShader: string;
}

const openness = /* glsl */ `
uniform vec4 uSpots[14];
/** How much a place stands between the eye and a squad, 0 to 1. */
float openAt(vec3 place) {
  float open = 0.0;
  if (place.y < 1.2) return open;
  for (int i = 0; i < 14; i++) {
    vec4 s = uSpots[i];
    if (s.w <= 0.0) continue;
    vec3 way = s.xyz - cameraPosition;
    float t = dot(place - cameraPosition, way) / dot(way, way);
    if (t > 0.985) continue;
    float near = length(place - cameraPosition - way * t);
    open = max(open, 1.0 - smoothstep(s.w * 0.7, s.w * 1.15, near));
  }
  return open;
}`;

// No sorting and no blending, cheap on a phone: every pixel covers a part of its samples, and a fine grain hides
// the steps between the parts. The material needs `alphaToCoverage`.
const holes = (open: string) => /* glsl */ `
{
  float keep = 1.0 - ${open} * 0.84;
  float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
  if (uSamples > 1.0) {
    float part = floor(keep * uSamples + grain) / uSamples;
    if (part <= 0.0) discard;
    diffuseColor.a *= min(part, 1.0);
  } else if (keep < grain) discard;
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
    .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>${holes("openAt(vPlace)")}`);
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
      `if (diffuseColor.a < alphaTest) discard;\ndiffuseColor.a = 1.0;${holes("vOpen")}`,
    );
}
