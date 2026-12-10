/**
 * Work that runs inside the web server when Inngest is missing, one piece at a time per key. It
 * matches the Inngest jobs' `concurrency: { limit: 1, key: profileId }`: a second folder read or
 * agent run for the same person waits for the first instead of running beside it and doubling the
 * memory and the model calls. The queue lives in this process only, which is what inline work has.
 */

const tails = new Map<string, Promise<unknown>>();

/** Runs `work` after every earlier piece of work with the same key; a failure does not block the next. */
export function runInlineInTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
  const before = tails.get(key) ?? Promise.resolve();
  const next = before.catch(() => undefined).then(work);
  const tail = next.catch(() => undefined);
  tails.set(key, tail);
  void tail.then(() => {
    if (tails.get(key) === tail) tails.delete(key);
  });
  return next;
}

/** How many keys have work waiting or running (for tests). */
export function inlineQueueSize(): number {
  return tails.size;
}
