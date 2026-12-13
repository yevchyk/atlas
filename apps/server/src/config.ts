/** Server settings from the environment. See .env.example. */
export interface Config {
  port: number;
  host: string;
  databaseUrl: string;
  redisUrl: string;
  /** Enables dev-only features such as the location simulator. Never true in production. */
  devMode: boolean;
  /** Closed alpha: registration needs an invite code. */
  inviteOnly: boolean;
  /** Folder for player-uploaded card art (local disk storage). */
  uploadDir: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? "127.0.0.1",
    databaseUrl: env.DATABASE_URL ?? "postgres://atlas:atlas@localhost:5432/atlas",
    redisUrl: env.REDIS_URL ?? "redis://localhost:6379",
    devMode: env.ATLAS_DEV_MODE === "true",
    inviteOnly: env.ATLAS_INVITE_ONLY === "true",
    uploadDir: env.ATLAS_UPLOAD_DIR ?? "./uploads",
  };
}
