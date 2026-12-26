/** Plays many measurements at once, one process to a core. */
import { fork } from "node:child_process";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import type { Troop } from "../../packages/shared/src/index";
import { loadContext, loadGrounds, measure, openGrounds } from "./arena";

export interface Job {
  troop: Troop;
  /** `real`: streets and a river, slower and closer to the game; `open`: bare ground. */
  ground: "real" | "open";
  rounds: number;
  count?: number;
}
export interface Answer {
  strength: number;
  error: number;
}

/** The child's side: answers one job after another. */
export function serve(): void {
  const context = loadContext();
  const real = loadGrounds();
  const open = openGrounds(real);
  process.on("message", ({ id, job }: { id: number; job: Job }) => {
    const { troop, ground, rounds, count } = job;
    const answer = measure(context, ground === "real" ? real : open, troop, {
      rounds,
      ...(count === undefined ? {} : { count }),
    });
    process.send?.({ id, answer });
  });
}

export function measureAll(jobs: readonly Job[]): Promise<Answer[]> {
  const answers: Answer[] = [];
  let next = 0;
  let left = jobs.length;
  return new Promise((done, fail) => {
    const hands = Array.from({ length: Math.min(jobs.length, availableParallelism()) }, () => {
      const child = fork(process.argv[1] ?? fileURLToPath(import.meta.url), ["serve"]);
      const give = () => {
        const id = next++;
        const job = jobs[id];
        if (job) child.send({ id, job });
      };
      child.on("message", ({ id, answer }: { id: number; answer: Answer }) => {
        answers[id] = answer;
        if (--left === 0) {
          for (const h of hands) h.kill();
          done(answers);
        } else give();
      });
      child.on("error", fail);
      give();
      return child;
    });
  });
}
