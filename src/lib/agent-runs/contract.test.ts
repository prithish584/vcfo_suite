import { describe, expect, it } from 'vitest';

import { GST_RUN_TRANSITIONS } from '@/lib/gstzen/run-state';
import {
  AGENT_RUN_CONTROLS,
  AGENT_RUN_KINDS,
  AGENT_RUN_STATUSES,
  ASK_RUN_STATUS,
  ASSIST_RUN_STATUS,
  GST_RETURN_STATUS,
  KIND_TABLE,
  LIVE_SESSION_STATUS,
  STATUS_BY_KIND,
  agentRunId,
  isOpenAgentRunStatus,
  parseAgentRunId,
  toAgentRunStatus,
} from './contract';

/**
 * The one run contract (Phase 4, A1): every status each run table can hold maps to exactly one
 * contract status. The lists below are the statuses the tables' own code writes; a new status in
 * one of those tables must be added to its map, or this test fails.
 */

const LIVE = ['starting', 'ready', 'your_turn', 'running', 'paused', 'done', 'cancelled', 'failed', 'expired'];
const ASSIST = ['running', 'waiting_user', 'done', 'failed', 'cancelled'];
const ASK = ['queued', 'running', 'waiting_reply', 'waiting_approval', 'waiting_user', 'done', 'failed', 'cancelled', 'over_budget', 'stopped'];

describe('the status set', () => {
  it('has the seven contract statuses', () => {
    expect([...AGENT_RUN_STATUSES]).toEqual(['queued', 'running', 'waiting_person', 'paused', 'done', 'failed', 'cancelled']);
  });

  it('names one table per kind', () => {
    expect(KIND_TABLE).toEqual({ session: 'live_browser_sessions', extension: 'assist_agent_runs', gst: 'gst_return_runs', ask: 'ask_runs' });
    expect([...AGENT_RUN_KINDS].sort()).toEqual(Object.keys(STATUS_BY_KIND).sort());
  });
});

describe('every table status maps to one contract status', () => {
  it.each([
    ['live_browser_sessions', LIVE, LIVE_SESSION_STATUS],
    ['assist_agent_runs', ASSIST, ASSIST_RUN_STATUS],
    ['gst_return_runs', Object.keys(GST_RUN_TRANSITIONS), GST_RETURN_STATUS],
    ['ask_runs', ASK, ASK_RUN_STATUS],
  ] as const)('%s', (_table, statuses, map) => {
    expect(Object.keys(map).sort()).toEqual([...statuses].sort());
    for (const s of statuses) expect(AGENT_RUN_STATUSES).toContain(map[s]);
  });

  it('maps the waits a person must act on to waiting_person', () => {
    expect(LIVE_SESSION_STATUS.your_turn).toBe('waiting_person');
    expect(LIVE_SESSION_STATUS.ready).toBe('waiting_person');
    expect(ASSIST_RUN_STATUS.waiting_user).toBe('waiting_person');
    expect(GST_RETURN_STATUS.consent_needed).toBe('waiting_person');
    expect(GST_RETURN_STATUS.saved).toBe('waiting_person');
    expect(GST_RETURN_STATUS.checked).toBe('waiting_person');
    expect(ASK_RUN_STATUS.waiting_approval).toBe('waiting_person');
    expect(ASK_RUN_STATUS.waiting_reply).toBe('waiting_person');
  });

  it('keeps paused only where a run can really pause', () => {
    const paused = AGENT_RUN_KINDS.filter((k) => Object.values(STATUS_BY_KIND[k]).includes('paused'));
    expect(paused).toEqual(['session']);
  });

  it('ends: filed is done, an expired session or a stopped fill is cancelled, over budget is failed', () => {
    expect(GST_RETURN_STATUS.filed).toBe('done');
    expect(LIVE_SESSION_STATUS.expired).toBe('cancelled');
    expect(ASK_RUN_STATUS.stopped).toBe('cancelled');
    expect(ASK_RUN_STATUS.over_budget).toBe('failed');
  });

  it('an unknown table status reads as failed, never as open', () => {
    expect(toAgentRunStatus('session', 'teleported')).toBe('failed');
    expect(toAgentRunStatus('ask', '')).toBe('failed');
    expect(toAgentRunStatus('gst', 'saving')).toBe('running');
  });
});

describe('open statuses and ids', () => {
  it('only queued, running, waiting_person and paused are open', () => {
    expect(AGENT_RUN_STATUSES.filter(isOpenAgentRunStatus)).toEqual(['queued', 'running', 'waiting_person', 'paused']);
  });

  it('round-trips a run id and refuses anything else', () => {
    const rowId = '11111111-1111-4111-8111-111111111111';
    expect(agentRunId('gst', rowId)).toBe(`gst:${rowId}`);
    expect(parseAgentRunId(`session:${rowId}`)).toEqual({ kind: 'session', rowId });
    expect(parseAgentRunId(`ask:${rowId.toUpperCase()}`)).toEqual({ kind: 'ask', rowId: rowId.toUpperCase() });
    for (const bad of ['', rowId, `robot:${rowId}`, 'session:not-a-uuid', `session:${rowId}:x`]) expect(parseAgentRunId(bad)).toBeNull();
  });

  it('has the five controls', () => {
    expect([...AGENT_RUN_CONTROLS]).toEqual(['start', 'status', 'pause', 'resume', 'cancel']);
  });
});
