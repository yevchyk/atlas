/** Limits of one picture: what fits into the uniforms below. */
export const most = { sways: 5, glows: 3, plumes: 2 } as const;

export const vertex = `
attribute vec2 corner;
varying vec2 v;
void main() {
  v = vec2(corner.x * 0.5 + 0.5, 0.5 - corner.y * 0.5);
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

/**
 * Brings a still painting to life: parts of it sway and breathe, breath steams, fires flicker, rain or snow falls.
 * All places are fractions of the picture, y goes down. The painting itself is only bent, never repainted.
 */
export const fragment = `
precision highp float;
varying vec2 v;
uniform sampler2D art;
uniform float time;
uniform float aspect;
uniform vec2 tilt;
uniform vec4 body;
uniform vec4 breath;
uniform vec2 breathing;
uniform vec4 swayAt[${most.sways}];
uniform vec4 swayBy[${most.sways}];
uniform vec4 glowAt[${most.glows}];
uniform vec4 glowOf[${most.glows}];
uniform vec4 plumeAt[${most.plumes}];
uniform vec2 plumeBy[${most.plumes}];
uniform vec4 flakes;
uniform vec4 flakeOf;
uniform vec4 air;
uniform vec3 haze;

float hash(vec2 p) {
  p = fract(p * vec2(233.34, 851.73));
  p += dot(p, p + 23.45);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float cloud(vec2 p) {
  return noise(p) * 0.55 + noise(p * 2.1 + 7.3) * 0.3 + noise(p * 4.3 + 1.7) * 0.15;
}
float soft(vec2 p, vec4 e) {
  vec2 d = (p - e.xy) / max(e.zw, vec2(0.001));
  float k = clamp(1.0 - dot(d, d), 0.0, 1.0);
  return k * k * (3.0 - 2.0 * k);
}

void main() {
  float near = soft(v, body);
  // Nothing at the very edge may be pulled in from outside the painting.
  vec2 rim = smoothstep(vec2(0.0), vec2(0.06), v) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - v);
  float keep = rim.x * rim.y;
  vec2 bend = tilt * (near - 0.35) * 0.022;

  float lungs = 0.5 - 0.5 * cos(time * breathing.y);
  bend += ((v - breath.xy) * breathing.x + vec2(0.0, breathing.x * 0.35)) * lungs * soft(v, breath);

  for (int i = 0; i < ${most.sways}; i++) {
    vec4 by = swayBy[i];
    float w = soft(v, swayAt[i]);
    vec2 away = v - swayAt[i].xy;
    float phase = (away.x + away.y * 0.7) * by.w + float(i) * 1.9;
    bend += by.xy * w * (sin(time * by.z - phase) + 0.45 * sin(time * by.z * 1.73 - phase * 1.6 + 1.3)) * 0.7;
  }

  vec2 at = clamp(v - bend * keep, 0.001, 0.999);
  vec3 color = texture2D(art, at).rgb;
  vec2 q = vec2(v.x * aspect, v.y);

  // Fire, eyes and lamps. Whole numbers of the kind: 0 shines by itself, 1 lights what is painted.
  for (int i = 0; i < ${most.glows}; i++) {
    vec4 g = glowAt[i];
    vec4 of = glowOf[i];
    float w = soft(v, vec4(g.xy, g.z / aspect, g.z));
    float slow = 0.6 + 0.4 * sin(time * 1.3 + float(i) * 0.6);
    float fire = 0.35 + 0.65 * noise(vec2(time * 5.0, float(i) * 9.0)) + 0.2 * sin(time * 2.1);
    color += of.a > 0.5 ? (color * 1.4 + 0.015) * of.rgb * w * (fire - 0.35) * 1.3 : of.rgb * w * w * slow;
  }

  // Lightning far behind: rare and short.
  float beat = floor(time / 6.5);
  float since = time - beat * 6.5 - 2.0 - hash(vec2(beat, 3.0)) * 3.0;
  float flash = since > 0.0 ? exp(-since * 7.0) + 0.7 * step(0.16, since) * exp(-(since - 0.16) * 9.0) : 0.0;
  color += vec3(0.62, 0.7, 0.85) * flash * air.w * (1.0 - near * 0.8) * (0.35 + 0.65 * (1.0 - v.y));

  // Mist drifts low and mostly behind the fighter.
  if (air.x > 0.0) {
    float low = 0.25 + 0.75 * smoothstep(air.y - 0.35, air.y + 0.3, v.y);
    float m = smoothstep(0.38, 0.85, cloud(q * vec2(2.2, 3.6) + vec2(time * 0.055, time * 0.012)));
    color = mix(color, haze, m * low * air.x * (1.0 - near * 0.72));
  }

  // Steam of a breath or smoke of a match: born at a point, carried away along its line.
  for (int i = 0; i < ${most.plumes}; i++) {
    vec4 p = plumeAt[i];
    float len = length(vec2(p.z * aspect, p.w));
    if (len > 0.0) {
      vec2 dir = vec2(p.z * aspect, p.w) / len;
      vec2 d = q - vec2(p.x * aspect, p.y);
      float along = dot(d, dir) / len;
      float across = dot(d, vec2(-dir.y, dir.x)) / len;
      across += (noise(vec2(along * 3.0 - time * 0.9, float(i) * 5.0)) - 0.5) * along * 0.8;
      float wide = 0.07 + along * 0.42;
      float shape = smoothstep(0.0, 0.07, along) * (1.0 - smoothstep(0.45, 1.25, along)) * smoothstep(wide, 0.0, abs(across));
      float puff = plumeBy[i].y > 0.5 ? 1.0 : smoothstep(0.1, 0.9, sin(time * breathing.y - along * 1.4 + float(i) * 1.1));
      float curl = 0.35 + 0.65 * cloud(vec2(along * 3.2 - time * 0.8, across * 4.0 + float(i) * 11.0));
      color = mix(color, vec3(0.8, 0.84, 0.88), clamp(shape * puff * curl * plumeBy[i].x, 0.0, 0.8));
    }
  }

  // Snow, sparks, leaves: flakes = how many, how large, speed down, wind; flakeOf = colour, 1 if they shine.
  if (flakes.x > 0.0) {
    for (int i = 0; i < 4; i++) {
      float layer = float(i);
      float scale = (9.0 - layer * 1.7) / flakes.y;
      vec2 g = q * scale;
      g += vec2(-time * flakes.w * (0.6 + layer * 0.25), -time * flakes.z * (0.7 + layer * 0.25)) * scale;
      g.x += sin(g.y * 0.9 + layer * 2.0) * 0.35;
      vec2 id = floor(g);
      float h = hash(id + layer * 17.0);
      if (h < flakes.x) {
        vec2 c = fract(g) - 0.5 - (vec2(hash(id + 3.1), hash(id + 8.7)) - 0.5) * 0.6;
        c += vec2(sin(time * 1.7 + h * 40.0), cos(time * 1.3 + h * 25.0)) * 0.06;
        float dot_ = smoothstep(0.13, 0.03, length(c) * (0.8 + 0.5 * hash(id + 1.9)));
        float blink = flakeOf.a > 0.5 ? 0.35 + 0.65 * abs(sin(time * 2.3 + h * 60.0)) : 0.75;
        color = flakeOf.a > 0.5 ? color + flakeOf.rgb * dot_ * blink : mix(color, flakeOf.rgb, dot_ * blink * (0.35 + layer * 0.16));
      }
    }
  }

  if (air.z > 0.0) {
    for (int i = 0; i < 3; i++) {
      float layer = float(i);
      vec2 r = vec2(q.x + v.y * 0.09, q.y);
      r = r * vec2(62.0 - layer * 14.0, 4.4 - layer * 0.7);
      float lane = floor(r.x);
      float speed = 5.2 + hash(vec2(lane, layer)) * 2.0;
      r.y -= time * speed;
      float h = hash(vec2(lane, floor(r.y) + layer * 31.0));
      vec2 c = fract(r);
      float drop = step(1.0 - air.z * 0.5, h) * smoothstep(0.1, 0.0, abs(c.x - 0.5)) * smoothstep(0.0, 0.5, c.y) * smoothstep(1.0, 0.72, c.y);
      color += vec3(0.62, 0.68, 0.74) * drop * (0.09 + layer * 0.045);
    }
  }

  gl_FragColor = vec4(color, 1.0);
}`;
