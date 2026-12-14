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

/**
 * How often inline work tells the database it is still alive. A restart stops the beat, so the
 * stale check (`STALE_INLINE_MS` in `stale-run.ts`, four missed beats) sees a stopped run within
 * about two minutes, even while one long file read writes no progress.
 */
export const INLINE_HEARTBEAT_MS = 30_000;

export interface Heartbeat {
  /** Settles after the first beat, so work can start once the run is marked as inline. */
  ready: Promise<void>;
  stop: () => void;
}

/**
 * Calls `beat` now and then every `everyMs` until `stop` is called or `beat` returns false (the run
 * no longer works). A failed beat is logged and the next one tries again. The timer does not keep
 * the process alive.
 */
export function startHeartbeat(beat: () => Promise<boolean | void>, everyMs = INLINE_HEARTBEAT_MS): Heartbeat {
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    stopped = true;
    if (timer) clearInterval(timer);
  };
  const tick = async () => {
    if (stopped) return;
    try {
      if ((await beat()) === false) stop();
    } catch (error) {
      console.warn('[ask-vcfo] heartbeat failed', error instanceof Error ? error.message.slice(0, 200) : error);
    }
  };
  const ready = tick();
  timer = setInterval(() => void tick(), everyMs);
  timer.unref?.();
  if (stopped) clearInterval(timer);
  return { ready, stop };
}

/** How many keys have work waiting or running (for tests). */
export function inlineQueueSize(): number {
  return tails.size;
}
