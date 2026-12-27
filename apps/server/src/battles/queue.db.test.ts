import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { listCards } from "../cards/service";
import { placeCastle } from "../castle/service";
import type { Pool } from "../db/pool";
import { changeWallet } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { loadBattleConfig } from "./config";
import { startBattleTimers } from "./queue";
import { startSiege } from "./service";

/**
 * Turn deadlines as BullMQ jobs (queue.ts): what happens when Redis is missing, which battles catch up
 * when the server starts, what job a new deadline becomes, what a job does when it fires, and that
 * nothing is scheduled after the timers stop. The catch-up rules themselves are tested in
 * battles.db.test.ts; here only the timer layer.
 *
 * Needs TEST_DATABASE_URL and TEST_REDIS_URL (CI starts both). The queue name is shared, so the
 * tests empty it before and after.
 */
const QUEUE = "battle-deadlines";
const UNKNOWN_UUID = "00000000-0000-4000-8000-000000000000";
const redisUrl = process.env.TEST_REDIS_URL;

if (!redisUrl && process.env.REQUIRE_DB_TESTS === "true") {
  throw new Error("REQUIRE_DB_TESTS=true but TEST_REDIS_URL is not set");
}

/** Polls until `check` returns something truthy, or fails after `ms`. */
async function waitFor<T>(check: () => Promise<T | null | undefined | false>, ms = 5000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > until) throw new Error(`condition not met within ${ms} ms`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("battle timers without Redis", () => {
  it("give up within about 3 s with a clear error, and never touch the database", async () => {
    const pool = {
      query: () => {
        throw new Error("the database must not be used when Redis is down");
      },
    } as unknown as Pool;
    const started = Date.now();
    // Port 1 on localhost: nothing listens there, so Redis never answers.
    await expect(startBattleTimers(pool, "redis://127.0.0.1:1", () => undefined)).rejects.toThrow(
      "Redis did not answer within 3 s",
    );
    const elapsed = Date.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(2900);
    expect(elapsed).toBeLessThan(6000);
  }, 10_000);
});

describe.skipIf(!hasTestDatabase || !redisUrl)("battle timers (needs TEST_DATABASE_URL and TEST_REDIS_URL)", () => {
  let db: TestDatabase;
  let inspect: Queue;
  let stop: (() => Promise<void>) | undefined;
  const logs: string[] = [];
  let lng = 31.0;
  const turnMs = loadBattleConfig().timing.turnSeconds.siege * 1000;

  beforeAll(async () => {
    db = await createTestDatabase();
    inspect = new Queue(QUEUE, { connection: new Redis(redisUrl as string, { maxRetriesPerRequest: null }) });
    await inspect.obliterate({ force: true });
  });

  afterEach(async () => {
    await stop?.();
    stop = undefined;
    logs.length = 0;
    await inspect.obliterate({ force: true });
  });

  afterAll(async () => {
    await inspect?.close();
    await db?.drop();
  });

  const start = async () => {
    stop = await startBattleTimers(db.pool, redisUrl as string, (msg) => logs.push(msg));
  };

  const newPlayer = async (name: string, at: { lat: number; lng: number }) => {
    const { rows } = await db.pool.query<{ id: string }>(
      "INSERT INTO players (name, level) VALUES ($1, 5) RETURNING id",
      [name],
    );
    const id = rows[0]?.id as string;
    await listCards(db.pool, id); // the starter squad
    await savePlayerCell(db.pool, id, at, "gps");
    return id;
  };

  /** An active siege of a fresh attacker on a fresh castle (far from every other castle). */
  const activeSiege = async (name: string) => {
    lng += 0.05;
    const home = { lat: 50.45, lng };
    const owner = await newPlayer(`Власник для ${name}`, home);
    const castle = await placeCastle(db.pool, owner, home, "iron-guild", Date.now() - 2 * 86_400_000);
    const player = await newPlayer(name, castle);
    await changeWallet(db.pool, player, { gold: 100_000, wood: 1000, ore: 1000 }, { reason: "dev_grant" });
    const battle = await startSiege(db.pool, player, castle.id);
    expect(battle.status).toBe("active");
    expect(battle.turn_deadline).not.toBeNull();
    return battle;
  };

  const readBattle = async (id: string) =>
    (
      await db.pool.query<{ turn_deadline: Date | null; state: { log: unknown[] }; status: string }>(
        "SELECT turn_deadline, state, status FROM battles WHERE id = $1",
        [id],
      )
    ).rows[0];

  /** Moves the battle's deadline into the past, as if the player had not moved in time. */
  const missDeadline = async (id: string, agoMs = 60_000) => {
    const deadline = new Date(Date.now() - agoMs);
    await db.pool.query("UPDATE battles SET turn_deadline = $2 WHERE id = $1", [id, deadline]);
    return deadline;
  };

  it("on start, catch up the battles whose deadline passed while the server was down, and only those", async () => {
    const missed = await activeSiege("Проспав");
    const waiting = await activeSiege("Ще думає");
    const deadline = await missDeadline(missed.id);
    const missedBefore = await readBattle(missed.id);
    const waitingBefore = await readBattle(waiting.id);

    await start();

    // The strategy made the missed move and the clock started again from the missed deadline.
    const missedAfter = await readBattle(missed.id);
    expect(missedAfter?.state.log.length).toBeGreaterThan(missedBefore?.state.log.length ?? 0);
    if (missedAfter?.status === "active") {
      expect(missedAfter.turn_deadline?.getTime()).toBe(deadline.getTime() + turnMs);
    }
    // A battle still within its time is left alone.
    expect(await readBattle(waiting.id)).toEqual(waitingBefore);
  });

  it("turn a new deadline into one delayed job, keyed by battle and deadline", async () => {
    await start();
    const before = Date.now();
    const battle = await activeSiege("Новий бій");
    const deadline = battle.turn_deadline as Date;
    const jobId = `${battle.id}-${deadline.getTime()}`;

    // Scheduling is fire-and-forget after the transaction, so wait for it.
    const job = await waitFor(() => inspect.getJob(jobId));
    expect(job.name).toBe("deadline");
    expect(job.data).toEqual({ battleId: battle.id });
    expect(await job.getState()).toBe("delayed");
    // Due at the deadline: the delay is the time left until then.
    expect(job.opts.delay).toBeGreaterThan(deadline.getTime() - Date.now() - 50);
    expect(job.opts.delay).toBeLessThanOrEqual(deadline.getTime() - before);
    expect(job.opts.delay).toBeGreaterThan(turnMs - 60_000);
    expect(job.opts.removeOnComplete).toBe(true);
    // Exactly one job for this battle.
    const delayed = await inspect.getDelayed();
    expect(delayed.filter((j) => j.data.battleId === battle.id).map((j) => j.id)).toEqual([jobId]);
  });

  it("when a job fires, the battle catches up and the next deadline is scheduled", async () => {
    await start();
    const battle = await activeSiege("Не встиг");
    const deadline = await missDeadline(battle.id);
    const before = await readBattle(battle.id);

    await inspect.add("deadline", { battleId: battle.id }, { jobId: "fire-now" });

    const after = await waitFor(async () => {
      const row = await readBattle(battle.id);
      return row && row.state.log.length > (before?.state.log.length ?? 0) ? row : null;
    });
    if (after.status === "active") {
      const next = deadline.getTime() + turnMs;
      expect(after.turn_deadline?.getTime()).toBe(next);
      await waitFor(() => inspect.getJob(`${battle.id}-${next}`));
    }
    expect(logs).toEqual([]);
  });

  it("a job for a battle that is not there fails and is logged with the battle id", async () => {
    await start();
    await inspect.add("deadline", { battleId: UNKNOWN_UUID }, { jobId: "no-such-battle" });
    const line = await waitFor(async () => logs.find((msg) => msg.includes(UNKNOWN_UUID)));
    expect(line).toMatch(new RegExp(`^battle deadline ${UNKNOWN_UUID} failed: `));
  });

  it("after stop, new deadlines schedule nothing (battles still catch up when read)", async () => {
    await start();
    await stop?.();
    stop = undefined;
    const battle = await activeSiege("Після зупинки");
    await sleep(300);
    expect(await inspect.getJob(`${battle.id}-${(battle.turn_deadline as Date).getTime()}`)).toBeUndefined();
    expect(await inspect.getDelayed()).toEqual([]);
  });
});
