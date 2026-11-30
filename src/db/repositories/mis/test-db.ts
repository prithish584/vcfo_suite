/**
 * A stand-in for `@/db/client` in the MIS repository tests. Each query builder call records an
 * entry in `calls` and resolves to the next array in `results`, in order. Use it as
 *
 *   vi.mock('@/db/client', async () => (await import('./test-db')).dbModule);
 *
 * and reset with `resetDb()` before each test.
 */
export type Call = { op: string; values?: unknown; set?: unknown };

export const calls: Call[] = [];
export const state: { results: unknown[][] } = { results: [] };

function chain(call: Call): unknown {
  const c: Record<string, unknown> = {};
  for (const m of ['from', 'where', 'orderBy', 'limit', 'leftJoin', 'innerJoin', 'returning', 'onConflictDoNothing', 'onConflictDoUpdate', 'groupBy']) {
    c[m] = () => c;
  }
  c.values = (v: unknown) => {
    call.values = v;
    return c;
  };
  c.set = (v: unknown) => {
    call.set = v;
    return c;
  };
  c.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(state.results.shift() ?? []).then(res, rej);
  return c;
}

function op(name: string) {
  return () => {
    const call: Call = { op: name };
    calls.push(call);
    return chain(call);
  };
}

const db = {
  select: op('select'),
  insert: op('insert'),
  update: op('update'),
  delete: op('delete'),
  transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
};

export const dbModule = { db };

export function resetDb(results: unknown[][] = []): void {
  calls.length = 0;
  state.results = results;
}

export function ops(): string[] {
  return calls.map((c) => c.op);
}
