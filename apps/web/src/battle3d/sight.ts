import { type IUniform, Vector4 } from "three";

/** Squads that must stay in sight: whatever hides them from the camera turns into a thin mesh. */
export const seeThrough = {
  spots: { value: Array.from({ length: 14 }, () => new Vector4(0, 0, 0, 0)) },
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

// An ordered pattern of holes: no sorting, no blending, cheap on a phone.
const holes = (open: string) => /* glsl */ `
#include <clipping_planes_fragment>
{
  vec2 g = mod(floor(gl_FragCoord.xy), 4.0);
  float grain = mod(g.x * 5.0 + g.y * 3.0 + mod(g.x * g.y, 3.0) * 2.0, 16.0) / 16.0;
  if (${open} * 0.86 > grain) discard;
}`;

/** For walls and roofs: their faces are large, so every pixel is asked. */
export function openWalls(shader: Shader): void {
  shader.uniforms.uSpots = seeThrough.spots;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vPlace;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlace = (modelMatrix * vec4(position, 1.0)).xyz;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\nvarying vec3 vPlace;${openness}`)
    .replace("#include <clipping_planes_fragment>", holes("openAt(vPlace)"));
}

/** For crowns of trees: leaves are small and lie in many layers, so only their corners are asked. */
export function openLeaves(shader: Shader): void {
  shader.uniforms.uSpots = seeThrough.spots;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\nvarying float vOpen;${openness}`)
    .replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nvOpen = openAt((modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz);",
    );
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying float vOpen;")
    .replace("#include <clipping_planes_fragment>", holes("vOpen"));
}
