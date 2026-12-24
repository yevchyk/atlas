// Packs the files of the build once, so the server gives them out without packing them for every player.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const dist = fileURLToPath(new URL("../dist", import.meta.url));
const text = /\.(html|js|mjs|css|json|svg|webmanifest|glb)$/;
let [before, after] = [0, 0];
for (const name of readdirSync(dist, { recursive: true })) {
  const path = join(dist, String(name));
  if (!text.test(path) || statSync(path).size < 1024) continue;
  const data = readFileSync(path);
  const packed = brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } });
  writeFileSync(`${path}.br`, packed);
  writeFileSync(`${path}.gz`, gzipSync(data, { level: 9 }));
  before += data.length;
  after += packed.length;
}
console.log(`packed ${Math.round(before / 1024)} KB of text into ${Math.round(after / 1024)} KB`);
