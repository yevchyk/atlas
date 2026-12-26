/**
 * Does the work every so often, one round at a time; `now` makes the first one at once. Returns what stops it and
 * waits for the round that is still going on.
 */
export function startRounds(
  everyMs: number,
  work: () => Promise<unknown>,
  failed: (error: Error) => void,
  { now = false }: { now?: boolean } = {},
): () => Promise<void> {
  let round: Promise<unknown> | null = null;
  const go = () => {
    round ??= work()
      .catch(failed)
      .finally(() => {
        round = null;
      });
  };
  if (now) go();
  const timer = setInterval(go, everyMs);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await round;
  };
}
