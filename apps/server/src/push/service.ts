import * as webpush from "web-push";
import type { Pool } from "../db/pool";

/** What the phone shows. `ref` is the battle: a tap opens it, and a newer note about it replaces the older one. */
export interface PushNote {
  title: string;
  text: string;
  ref: string;
}

export interface Subscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** A phone, a tablet, a computer or two. The oldest browsers above this are forgotten. */
const DEVICES = 5;
/** A note about a battle is stale after an hour: the game itself tells more by then. */
const TTL_SECONDS = 3600;
const TIMEOUT_MS = 10_000;

/**
 * Push services of the browsers. The address comes from the player's browser and the server posts to it,
 * so anything else is refused: otherwise a player could make the server call any address inside its network.
 */
const services = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)+notify\.windows\.com$/,
];

export function isPushService(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    services.some((s) => s.test(url.hostname))
  );
}

interface Keys {
  publicKey: string;
  privateKey: string;
}

/** The server's key pair. Made on first use; two servers that start at once end up with the same one. */
export async function pushKeys(pool: Pool): Promise<Keys> {
  const find = async () =>
    (await pool.query<Keys>('SELECT public_key AS "publicKey", private_key AS "privateKey" FROM push_keys')).rows[0];
  const known = await find();
  if (known) return known;
  const made = webpush.generateVAPIDKeys();
  await pool.query("INSERT INTO push_keys (public_key, private_key) VALUES ($1, $2) ON CONFLICT DO NOTHING", [
    made.publicKey,
    made.privateKey,
  ]);
  return (await find()) as Keys;
}

export async function subscribe(
  pool: Pool,
  playerId: string,
  sessionId: string,
  { endpoint, keys }: Subscription,
): Promise<void> {
  // The same browser may pass to another player: the last one to log in gets the notes.
  await pool.query(
    `INSERT INTO push_subscriptions (endpoint, session_id, player_id, p256dh, auth) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE SET session_id = $2, player_id = $3, p256dh = $4, auth = $5, created_at = now()`,
    [endpoint, sessionId, playerId, keys.p256dh, keys.auth],
  );
  await pool.query(
    `DELETE FROM push_subscriptions WHERE endpoint IN (
       SELECT endpoint FROM push_subscriptions WHERE player_id = $1 ORDER BY created_at DESC OFFSET $2)`,
    [playerId, DEVICES],
  );
}

export async function unsubscribe(pool: Pool, playerId: string, endpoint: string): Promise<void> {
  await pool.query("DELETE FROM push_subscriptions WHERE player_id = $1 AND endpoint = $2", [playerId, endpoint]);
}

/** Hands a message to a push service. Tests put their own in its place. */
export type Send = (to: Subscription, body: string, options: webpush.RequestOptions) => Promise<unknown>;

/** Carries notes to all browsers of a player. The text is encrypted for the browser; the push service cannot read it. */
export function pushCarrier(
  pool: Pool,
  contact: string,
  log: (msg: string) => void,
  send: Send = (to, body, options) => webpush.sendNotification(to, body, options),
): (playerId: string, note: PushNote) => Promise<void> {
  return async (playerId, note) => {
    const { rows } = await pool.query<{ endpoint: string; p256dh: string; auth: string }>(
      `SELECT p.endpoint, p.p256dh, p.auth FROM push_subscriptions p JOIN sessions s ON s.id = p.session_id
       WHERE p.player_id = $1 AND s.expires_at > now()`,
      [playerId],
    );
    if (rows.length === 0) return;
    const keys = await pushKeys(pool);
    await Promise.all(
      rows.map(async ({ endpoint, p256dh, auth }) => {
        try {
          await send({ endpoint, keys: { p256dh, auth } }, JSON.stringify(note), {
            vapidDetails: { subject: contact, ...keys },
            TTL: TTL_SECONDS,
            urgency: "high",
            // While the phone is offline only the latest note about each battle waits for it.
            topic: note.ref.replaceAll("-", ""),
            timeout: TIMEOUT_MS,
          });
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          // The browser has taken its permission back, or the app is gone.
          if (status === 404 || status === 410) await unsubscribe(pool, playerId, endpoint);
          else log(`a note did not reach ${new URL(endpoint).hostname}: ${status ?? (error as Error).message}`);
        }
      }),
    );
  };
}
