import { isConnectorId, type ConnectorId } from '@/data/connections';

/**
 * The chat's Connect button (fix_plan 4.4). A connector tool that a connection would fix answers
 * with `connect: '<connector id>'` beside its error (`not_connected`, `needs_reconnect`, ...). The
 * answer path and the agent loop read this turn's tool results here, and the answer carries the
 * connector so the chat draws "<Name> is not connected" with a Connect button.
 */

export interface ConnectHint {
  connector: ConnectorId;
}

/** The last tool result in this turn that asked for a connection, or undefined when none did. */
export function connectHintFrom(records: ReadonlyArray<{ result: unknown }>): ConnectHint | undefined {
  for (const record of [...records].reverse()) {
    const result = record.result;
    if (!result || typeof result !== 'object') continue;
    const { connect, error } = result as { connect?: unknown; error?: unknown };
    if (typeof error === 'string' && isConnectorId(connect)) return { connector: connect };
  }
  return undefined;
}

/**
 * The answer with the code's own hint: set when a tool asked for a connection, and removed
 * otherwise, so a model never adds a Connect button on its own.
 */
export function withConnectHint<T extends { connect?: ConnectHint }>(answer: T, hint: ConnectHint | undefined): T {
  if (hint) return { ...answer, connect: hint };
  if (!('connect' in answer)) return answer;
  const { connect: _dropped, ...rest } = answer;
  void _dropped;
  return rest as T;
}
