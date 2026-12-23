import { fallings, type LivingScene } from "./scenes";
import { fragment, most, vertex } from "./shader";

export interface LivingPlayer {
  /** Where the player holds the card: −1..1 to each side. */
  tilt(x: number, y: number): void;
  /** Draws the moment `seconds`, whatever the clock says. */
  draw(seconds: number): void;
  play(): void;
  stop(): void;
  free(): void;
}

/** Pictures are soft paintings: more pixels than this would only cost battery. */
const PIXELS = 720;
/** Milliseconds between frames: thirty a second are enough for mist and hair. */
const FRAME = 31;

function compile(gl: WebGLRenderingContext, kind: number, text: string): WebGLShader | null {
  const shader = gl.createShader(kind);
  if (!shader) return null;
  gl.shaderSource(shader, text);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

const flat = (list: ReadonlyArray<readonly number[]>, count: number, width: number): Float32Array => {
  const out = new Float32Array(count * width);
  for (const [i, row] of list.slice(0, count).entries()) out.set(row, i * width);
  return out;
};

/** Plays a painting on a canvas. Null when the device cannot do it: the still picture under it stays. */
export function livingPlayer(
  canvas: HTMLCanvasElement,
  picture: HTMLImageElement,
  scene: LivingScene,
): LivingPlayer | null {
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
  if (!gl) return null;
  const [vs, fs] = [compile(gl, gl.VERTEX_SHADER, vertex), compile(gl, gl.FRAGMENT_SHADER, fragment)];
  const program = gl.createProgram();
  if (!vs || !fs || !program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  // biome-ignore lint/correctness/useHookAtTopLevel: a WebGL call, not a React hook
  gl.useProgram(program);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, picture);
  for (const [name, value] of [
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
  ] as const)
    gl.texParameteri(gl.TEXTURE_2D, name, value);

  const at = (name: string) => gl.getUniformLocation(program, name);
  const { breath, falling } = scene;
  const flake = falling && fallings[falling.kind];
  gl.uniform1f(at("aspect"), picture.naturalWidth / picture.naturalHeight);
  gl.uniform4fv(at("body"), scene.body);
  gl.uniform4fv(at("breath"), breath?.at ?? [0, 0, 0, 0]);
  gl.uniform2f(at("breathing"), breath ? (breath.by ?? 0.02) : 0, breath?.speed ?? 1.4);
  const { sways = [], glows = [], plumes = [] } = scene;
  gl.uniform4fv(
    at("swayAt"),
    flat(
      sways.map((s) => s.at),
      most.sways,
      4,
    ),
  );
  gl.uniform4fv(
    at("swayBy"),
    flat(
      sways.map((s) => [...s.by, s.speed ?? 1.5, s.waves ?? 0]),
      most.sways,
      4,
    ),
  );
  gl.uniform4fv(
    at("glowAt"),
    flat(
      glows.map((g) => g.at),
      most.glows,
      4,
    ),
  );
  gl.uniform4fv(
    at("glowOf"),
    flat(
      glows.map((g) => [...g.color, g.lights ? 1 : 0]),
      most.glows,
      4,
    ),
  );
  gl.uniform4fv(
    at("plumeAt"),
    flat(
      plumes.map((p) => p.at),
      most.plumes,
      4,
    ),
  );
  gl.uniform2fv(
    at("plumeBy"),
    flat(
      plumes.map((p) => [p.much ?? 0.7, p.smoke ? 1 : 0]),
      most.plumes,
      2,
    ),
  );
  gl.uniform4f(at("flakes"), falling?.much ?? 0, flake?.size ?? 1, flake?.speed ?? 0, falling?.wind ?? 0.02);
  gl.uniform4fv(at("flakeOf"), flake ? [...flake.color, flake.shines ? 1 : 0] : [0, 0, 0, 0]);
  gl.uniform4f(at("air"), scene.mist?.[0] ?? 0, scene.mist?.[1] ?? 0.5, scene.rain ?? 0, scene.storm ?? 0);
  gl.uniform3fv(at("haze"), scene.haze ?? [0.6, 0.65, 0.68]);
  const [clock, leaning] = [at("time"), at("tilt")];

  const wanted = { x: 0, y: 0 };
  const now = { x: 0, y: 0 };
  let frame = 0;
  let from: number | null = null;
  let last = 0;

  const draw = (seconds: number) => {
    const ratio = canvas.clientHeight / Math.max(1, canvas.clientWidth);
    const width = Math.round(Math.min(PIXELS, canvas.clientWidth * Math.min(2, window.devicePixelRatio)));
    if (width === 0) return;
    if (canvas.width !== width) {
      canvas.width = width;
      canvas.height = Math.round(width * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    // Without a hand on it the card turns a little by itself.
    now.x += (wanted.x + Math.sin(seconds * 0.37) * 0.35 - now.x) * 0.08;
    now.y += (wanted.y + Math.sin(seconds * 0.29 + 1) * 0.25 - now.y) * 0.08;
    gl.uniform1f(clock, seconds);
    gl.uniform2f(leaning, now.x, now.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const tick = (ms: number) => {
    frame = requestAnimationFrame(tick);
    from ??= ms;
    if (ms - last < FRAME) return;
    last = ms;
    draw((ms - from) / 1000);
  };

  return {
    tilt: (x, y) => Object.assign(wanted, { x, y }),
    draw,
    play: () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tick);
    },
    stop: () => cancelAnimationFrame(frame),
    free: () => {
      cancelAnimationFrame(frame);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
