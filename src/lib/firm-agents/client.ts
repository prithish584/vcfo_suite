import 'server-only';

import Anthropic from '@anthropic-ai/sdk';
import { claudeAgentsApiKey } from '@/lib/secrets/app-secrets';
import { withSecretRetry, type RuntimeSecret } from '@/lib/secrets/runtime-secret';
import { agentCodeFromName, readFirmAgentConfig, type FirmAgentCode, type FirmAgentConfig } from './config';
import { deriveTurn, type CustomCall, type PendingCall, type SessionEvent, type TurnView } from './turn';

/**
 * The calls VCFO Suite makes to the firm's Claude console, the same calls SBC Firm OS makes
 * (src/lib/claudeAgents/{client,setup,asking,collect}.ts there). Each call is short and complete:
 * the card polls, so nothing holds a stream open. No call is made without a key.
 */

/** A bound on one call to Claude, so a stalled connection cannot hold a request open. */
const CALL_TIMEOUT_MS = 30_000;
const RETRIES = 2;
const PAGE_SIZE = 100;
/** Agents, the environment and the vaults change rarely; they are read again after this. */
const LOOKUP_TTL_MS = 10 * 60 * 1000;
const CUSTOM_TOOL_REFUSAL = 'This tool is not available from VCFO Suite.';

export const VCFO_SOURCE_TAG = 'vcfo-suite';

export class FirmAgentsError extends Error {
  constructor(
    readonly code: 'not_configured' | 'off' | 'no_agent' | 'no_environment' | 'unauthorized' | 'unreachable',
    message: string,
  ) {
    super(message);
    this.name = 'FirmAgentsError';
  }
}

type ClientFactory = (apiKey: string, config: FirmAgentConfig) => Anthropic;

const defaultFactory: ClientFactory = (apiKey, config) =>
  new Anthropic({
    apiKey,
    ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
    // Only for a key that can act on more than one workspace; it names the one the agents live in.
    ...(config.workspaceId ? { defaultHeaders: { 'anthropic-workspace-id': config.workspaceId } } : {}),
    timeout: CALL_TIMEOUT_MS,
    maxRetries: RETRIES,
  });

let factory: ClientFactory = defaultFactory;
let configForTests: FirmAgentConfig | null = null;
let apiKey: RuntimeSecret = claudeAgentsApiKey;

/** Tests swap in a fake client, settings and key; nothing reaches the network. */
export function setFirmAgentsForTests(input: { factory?: ClientFactory; config?: FirmAgentConfig; secret?: RuntimeSecret } | null): void {
  factory = input?.factory ?? defaultFactory;
  configForTests = input?.config ?? null;
  apiKey = input?.secret ?? claudeAgentsApiKey;
  agentCache = null;
  placeCache = null;
}

export function firmAgentConfig(): FirmAgentConfig {
  return configForTests ?? readFirmAgentConfig();
}

function isUnauthorized(err: unknown): boolean {
  return (err as { status?: unknown } | null)?.status === 401;
}

/** Runs `fn` with a client for the console key. A 401 reads the key again once (rotation needs no redeploy). */
export async function withFirmClient<T>(fn: (client: Anthropic, config: FirmAgentConfig) => Promise<T>): Promise<T> {
  const config = firmAgentConfig();
  if (config.off) throw new FirmAgentsError('off', 'Firm OS agents are switched off in this app.');
  if (!config.configured) throw new FirmAgentsError('not_configured', 'API key not set.');
  try {
    return await withSecretRetry(
      apiKey,
      (key) => {
        if (!key) throw new FirmAgentsError('not_configured', 'API key not set.');
        return fn(factory(key, config), config);
      },
      isUnauthorized,
    );
  } catch (err) {
    if (isUnauthorized(err)) throw new FirmAgentsError('unauthorized', 'The Claude console refused the API key.');
    // withSecretRetry says so when the secret holds no value (an empty Secrets Manager secret).
    if (err instanceof Error && !(err instanceof FirmAgentsError) && / is not set$/.test(err.message)) {
      throw new FirmAgentsError('not_configured', 'API key not set.');
    }
    throw err;
  }
}

/* ------------------------------------------------------------------ agent and place */

let agentCache: { at: number; byCode: Partial<Record<FirmAgentCode, { id: string; name: string }>> } | null = null;

/** The console agent for a code: the one the settings name, else the one whose name carries the code. */
export async function resolveAgent(client: Anthropic, config: FirmAgentConfig, code: FirmAgentCode, now = Date.now()): Promise<{ id: string; name: string }> {
  const pinned = config.agentIds[code];
  if (pinned) return { id: pinned, name: code };
  if (!agentCache || now - agentCache.at > LOOKUP_TTL_MS) {
    const byCode: Partial<Record<FirmAgentCode, { id: string; name: string }>> = {};
    for await (const agent of client.beta.agents.list({ limit: PAGE_SIZE })) {
      const found = agentCodeFromName(agent.name);
      if (found && !byCode[found]) byCode[found] = { id: agent.id, name: agent.name };
    }
    agentCache = { at: now, byCode };
  }
  const hit = agentCache.byCode[code];
  if (!hit) throw new FirmAgentsError('no_agent', `The Claude console has no agent named "SBC GST ${code}".`);
  return hit;
}

let placeCache: { at: number; environmentId: string; vaultIds: string[] } | null = null;

/** Where sessions run and which vaults sign the agent's connectors in (the live browser among them). */
export async function resolvePlace(client: Anthropic, config: FirmAgentConfig, now = Date.now()): Promise<{ environmentId: string; vaultIds: string[] }> {
  if (placeCache && now - placeCache.at <= LOOKUP_TTL_MS) return placeCache;
  let environmentId = config.environmentId;
  if (!environmentId) {
    for await (const env of client.beta.environments.list({ limit: 20 })) {
      environmentId = env.id;
      break;
    }
  }
  if (!environmentId) throw new FirmAgentsError('no_environment', 'The Claude console lists no environment for the agents to run in.');
  let vaultIds = config.vaultIds;
  if (vaultIds.length === 0) {
    const found: string[] = [];
    for await (const vault of client.beta.vaults.list({ limit: 10 })) {
      found.push(vault.id);
      if (found.length >= 10) break;
    }
    vaultIds = found;
  }
  placeCache = { at: now, environmentId, vaultIds };
  return placeCache;
}

/* --------------------------------------------------------------------- sessions */

export interface StartInput {
  agentId: string;
  environmentId: string;
  vaultIds: string[];
  title: string;
  /** At most 16 pairs, each value at most 512 characters. */
  metadata: Record<string, string>;
  text: string;
}

export async function startSession(client: Anthropic, input: StartInput): Promise<string> {
  const session = await client.beta.sessions.create({
    agent: input.agentId,
    environment_id: input.environmentId,
    ...(input.vaultIds.length > 0 ? { vault_ids: input.vaultIds } : {}),
    title: input.title.slice(0, 200),
    metadata: Object.fromEntries(Object.entries(input.metadata).map(([k, v]) => [k, v.slice(0, 512)])),
  });
  await sendText(client, session.id, input.text);
  return session.id;
}

export async function sessionMetadata(client: Anthropic, sessionId: string): Promise<Record<string, string>> {
  const session = await client.beta.sessions.retrieve(sessionId);
  return (session.metadata ?? {}) as Record<string, string>;
}

/** The session's events from the person's last message to now, oldest first. */
export async function eventsSinceLastMessage(client: Anthropic, sessionId: string): Promise<SessionEvent[]> {
  const found: SessionEvent[] = [];
  for await (const event of client.beta.sessions.events.list(sessionId, { order: 'desc', limit: PAGE_SIZE })) {
    found.push(event);
    if (event.type === 'user.message') break;
  }
  return found.reverse();
}

/**
 * One look at the turn. A call to one of the agent's own custom tools, which VCFO Suite cannot run,
 * is answered with an error so the session does not wait for ever (Firm OS does the same).
 */
export async function readTurn(client: Anthropic, sessionId: string): Promise<TurnView> {
  const view = deriveTurn(await eventsSinceLastMessage(client, sessionId));
  if (view.unansweredCustom.length > 0) {
    await refuseCustomCalls(client, sessionId, view.unansweredCustom).catch(() => undefined);
    return { ...view, state: 'running' };
  }
  return view;
}

export async function refuseCustomCalls(client: Anthropic, sessionId: string, calls: CustomCall[]): Promise<void> {
  await client.beta.sessions.events.send(sessionId, {
    events: calls.map((call) => ({
      type: 'user.custom_tool_result' as const,
      custom_tool_use_id: call.id,
      content: [{ type: 'text' as const, text: CUSTOM_TOOL_REFUSAL }],
      is_error: true,
      ...(call.threadId ? { session_thread_id: call.threadId } : {}),
    })),
  });
}

export async function sendText(client: Anthropic, sessionId: string, text: string): Promise<void> {
  await client.beta.sessions.events.send(sessionId, { events: [{ type: 'user.message', content: [{ type: 'text', text }] }] });
}

export async function confirmCall(client: Anthropic, sessionId: string, call: PendingCall, allow: boolean, denyMessage: string): Promise<void> {
  await client.beta.sessions.events.send(sessionId, {
    events: [
      {
        type: 'user.tool_confirmation',
        tool_use_id: call.id,
        result: allow ? 'allow' : 'deny',
        ...(allow ? {} : { deny_message: denyMessage }),
        ...(call.threadId ? { session_thread_id: call.threadId } : {}),
      },
    ],
  });
}

export async function interruptSession(client: Anthropic, sessionId: string): Promise<void> {
  await client.beta.sessions.events.send(sessionId, { events: [{ type: 'user.interrupt' }] });
}
