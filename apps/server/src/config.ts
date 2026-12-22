/** Server settings from the environment. See .env.example. */
export interface Config {
  port: number;
  host: string;
  databaseUrl: string;
  redisUrl: string;
  /** Enables dev-only features such as the location simulator. Never true in production. */
  devMode: boolean;
  /** Contact that push services of browsers may write to when something is wrong with our notes: mailto: or https:. */
  pushContact: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? "127.0.0.1",
    databaseUrl: env.DATABASE_URL ?? "postgres://atlas:atlas@localhost:5432/atlas",
    redisUrl: env.REDIS_URL ?? "redis://localhost:6379",
    devMode: env.ATLAS_DEV_MODE === "true",
    pushContact: env.ATLAS_PUSH_CONTACT ?? "mailto:nobody@example.com",
  };
}
