import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/**
 * Where uploaded art bytes live. Local disk for development and the alpha; swap in S3/R2 later
 * without touching the routes.
 */
export interface ArtStorage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}

/** Keys are ids the server made (uuids): nothing from the client ever becomes part of a path. */
const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function diskArtStorage(dir: string): ArtStorage {
  const root = resolve(dir);
  const path = (key: string) => {
    if (!KEY.test(key)) throw new Error(`invalid art key "${key}"`);
    return join(root, key.slice(0, 2), key);
  };
  return {
    async put(key, data) {
      const file = path(key);
      await mkdir(join(root, key.slice(0, 2)), { recursive: true });
      await writeFile(file, data);
    },
    async get(key) {
      try {
        return await readFile(path(key));
      } catch (error) {
        if ((error as { code?: string }).code === "ENOENT") return null;
        throw error;
      }
    },
    async delete(key) {
      await rm(path(key), { force: true });
    },
  };
}
