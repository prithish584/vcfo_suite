import { describe, expect, it } from 'vitest';

import { agentCodeFor, agentCodeFromName, firmAgentBlockedNote, parseAgentIds, readFirmAgentConfig, safeLiveViewUrl, subjectKeyOf } from './config';
import { gateOfCall, gateOfText, mayAllow, waitingForPerson } from './gates';
import { buildPacket, carryOnMessage, PACKET_MAX_CHARS } from './packet';
import { lastJsonBlock, readReturnResult } from './result';
import { deriveTurn, type SessionEvent } from './turn';

/** Plan A: the pure parts of Run on portal. No network, no SDK client, no db. */

const ev = (e: Record<string, unknown>) => e as unknown as SessionEvent;
const userMessage = ev({ type: 'user.message', id: 'm1', content: [{ type: 'text', text: 'go' }] });
const agentSays = (text: string, thread: string | null = null) => ev({ type: 'agent.message', id: `a-${text.length}`, content: [{ type: 'text', text }], session_thread_id: thread });
const idle = (stop: string) => ev({ type: 'session.status_idle', id: `i-${stop}`, stop_reason: { type: stop } });

describe('settings', () => {
  it('is off until the API key is set, and names the missing setting', () => {
    const c = readFirmAgentConfig({});
    expect(c.configured).toBe(false);
    expect(c.missing).toEqual(['CLAUDE_AGENTS_API_KEY']);
    expect(firmAgentBlockedNote(c)).toMatch(/API key not set/);
  });

  it('is on with the key alone, or with its Secrets Manager id', () => {
    expect(readFirmAgentConfig({ CLAUDE_AGENTS_API_KEY: 'sk-x' })).toMatchObject({ configured: true, keySource: 'env', missing: [] });
    expect(readFirmAgentConfig({ CLAUDE_AGENTS_API_KEY_SECRET_ID: 'vcfo/claude-agents' })).toMatchObject({ configured: true, keySource: 'secrets_manager' });
    expect(firmAgentBlockedNote(readFirmAgentConfig({ CLAUDE_AGENTS_API_KEY: 'sk-x' }))).toBeNull();
  });

  it('the off switch wins over the key', () => {
    const c = readFirmAgentConfig({ CLAUDE_AGENTS_API_KEY: 'sk-x', FIRM_AGENTS_OFF: '1' });
    expect(c.configured).toBe(false);
    expect(firmAgentBlockedNote(c)).toMatch(/switched off/);
  });

  it('reads the optional settings and drops odd values', () => {
    const c = readFirmAgentConfig({
      CLAUDE_AGENTS_API_KEY: 'sk-x',
      CLAUDE_AGENTS_VAULT_IDS: 'vlt_1, vlt 2, vlt_3',
      CLAUDE_AGENTS_ENVIRONMENT_ID: ' env_1 ',
      CLAUDE_AGENTS_AGENT_IDS: 'G01=agent_a, g05=agent_b, X99=agent_c, G02=bad id',
    });
    expect(c.vaultIds).toEqual(['vlt_1', 'vlt_3']);
    expect(c.environmentId).toBe('env_1');
    expect(c.agentIds).toEqual({ G01: 'agent_a', G05: 'agent_b' });
    expect(parseAgentIds(undefined)).toEqual({});
  });

  it('takes only an https live view address', () => {
    expect(safeLiveViewUrl('https://live.sbctrack.in/view')).toBe('https://live.sbctrack.in/view');
    expect(safeLiveViewUrl('http://live.sbctrack.in')).toBeNull();
    expect(safeLiveViewUrl('javascript:alert(1)')).toBeNull();
    expect(safeLiveViewUrl('https://user:pw@live.sbctrack.in')).toBeNull();
    expect(safeLiveViewUrl('')).toBeNull();
  });

  it('maps each card to its Firm OS agent', () => {
    expect(agentCodeFor({ kind: 'registration', stepId: 'reg-4' })).toBe('G01');
    expect(agentCodeFor({ kind: 'registration', stepId: 'reg-5' })).toBe('G07');
    expect(agentCodeFor({ kind: 'registration', stepId: 'reg-1' })).toBeNull();
    expect(agentCodeFor({ kind: 'obligation', obligationId: 'gst-gstr-3b', instanceId: 'i1' })).toBe('G05');
    expect(agentCodeFor({ kind: 'obligation', obligationId: 'tds-24q', instanceId: 'i1' })).toBeNull();
    expect(subjectKeyOf({ kind: 'obligation', obligationId: 'gst-gstr-1', instanceId: 'i9' })).toBe('obligation:i9');
  });

  it('reads the agent code from a console agent name the way Firm OS does', () => {
    expect(agentCodeFromName('SBC GST G01 Registration & amendments')).toBe('G01');
    expect(agentCodeFromName('sbc gst g05 GSTR-3B')).toBe('G05');
    expect(agentCodeFromName('SBC GST Lane Agent')).toBe('GST-00');
    expect(agentCodeFromName('SBC GST G13 Something')).toBeNull();
    expect(agentCodeFromName('Other agent G01')).toBeNull();
  });
});

describe('reading a turn', () => {
  it('is running until the session goes idle', () => {
    expect(deriveTurn([userMessage, ev({ type: 'session.status_running', id: 'r' })]).state).toBe('running');
    expect(deriveTurn([userMessage]).state).toBe('running');
  });

  it('joins the main thread reply and leaves sub-agent messages out', () => {
    const t = deriveTurn([userMessage, agentSays('Filled page 1.'), agentSays('inside', 'th_1'), agentSays('Your turn: type the captcha.'), idle('end_turn')]);
    expect(t.state).toBe('completed');
    expect(t.reply).toBe('Filled page 1.\n\nYour turn: type the captcha.');
  });

  it('lists a call that waits for a yes, and drops it once answered', () => {
    const call = ev({ type: 'agent.mcp_tool_use', id: 'tu_1', name: 'click', mcp_server_name: 'live-browser', input: { selector: '#next' }, evaluated_permission: 'ask' });
    const waiting = deriveTurn([userMessage, call, idle('requires_action')]);
    expect(waiting.state).toBe('needs_approval');
    expect(waiting.pending).toEqual([{ id: 'tu_1', tool: 'click', connector: 'live-browser', input: '{"selector":"#next"}', threadId: null }]);
    const answered = deriveTurn([userMessage, call, ev({ type: 'user.tool_confirmation', id: 'c', tool_use_id: 'tu_1', result: 'allow' }), idle('requires_action')]);
    expect(answered.pending).toEqual([]);
    expect(answered.state).toBe('running');
  });

  it('says why a session stopped', () => {
    const t = deriveTurn([userMessage, ev({ type: 'session.error', id: 'e', error: { type: 'mcp_connection_failed_error' } }), ev({ type: 'session.status_terminated', id: 't' })]);
    expect(t.state).toBe('failed');
    expect(t.problem).toMatch(/could not be reached/);
    expect(deriveTurn([userMessage, idle('budget_reached')]).problem).toMatch(/spend limit/);
  });

  it('notes calls to custom tools that nobody answered', () => {
    const t = deriveTurn([userMessage, ev({ type: 'agent.custom_tool_use', id: 'cu_1', name: 'mine', input: {} })]);
    expect(t.unansweredCustom).toEqual([{ id: 'cu_1', threadId: null }]);
  });
});

describe("the person's steps", () => {
  it("never allows a person's step, whatever the yes", () => {
    expect(gateOfCall({ tool: 'click', input: '{"text":"Submit with EVC"}' })).toBe('submit');
    expect(mayAllow({ tool: 'click', input: '{"text":"Submit with EVC"}' })).toBe(false);
    expect(mayAllow({ tool: 'click', input: '{"text":"Final Submit"}' })).toBe(false);
    expect(mayAllow({ tool: 'click', input: '{"text":"Pay Now"}' })).toBe(false);
    expect(mayAllow({ tool: 'click', input: '{"selector":"#btn-make-payment"}' })).toBe(false);
    expect(mayAllow({ tool: 'type', input: '{"field":"captcha","value":"x7k2"}' })).toBe(false);
    expect(mayAllow({ tool: 'type', input: '{"field":"otp","value":"123456"}' })).toBe(false);
    expect(mayAllow({ tool: 'type', input: '{"field":"trade_name","value":"Orbit Labs"}' })).toBe(true);
  });

  it('names the step a call or a text is about', () => {
    expect(gateOfCall({ tool: 'type', input: '{"field":"captcha"}' })).toBe('captcha');
    expect(gateOfText('Please enter the OTP sent to the mobile')).toBe('otp');
    expect(gateOfText('Aadhaar authentication link sent')).toBe('aadhaar');
    expect(gateOfText('Sign with DSC')).toBe('dsc_evc');
    expect(gateOfText('Filled the trade name')).toBeNull();
  });

  it('reads a hand-over at the end of a reply', () => {
    expect(waitingForPerson('Page 2 is filled. Your turn: type the captcha in the live browser.')).toEqual({ waiting: true, gate: 'captcha' });
    expect(waitingForPerson('All filled. Over to you.')).toEqual({ waiting: true, gate: null });
    expect(waitingForPerson('Filled page 3 of 9.')).toEqual({ waiting: false, gate: null });
  });
});

describe('the packet and the result', () => {
  const base = {
    agentCode: 'G01' as const,
    task: 'New GST registration (Form GST REG-01)',
    companyName: 'Orbit Labs Private Limited',
    values: { partA: { pan: 'AAACO1234F' } },
    documents: [{ label: 'PAN card', fileName: 'pan.pdf', portalLimitKb: 1024 }],
    missing: [{ label: 'Bank account number', where: 'Banking step', required: true }],
    resultExample: { form: 'gst-reg-01', arn: 'AA…' },
  };

  it('carries the rules, the values, the documents by name and what is missing', () => {
    const text = buildPacket(base);
    expect(text).toMatch(/Never press Submit, File or Pay/);
    expect(text).toMatch(/Your turn:/);
    expect(text).toContain('AAACO1234F');
    expect(text).toContain('- PAN card (file pan.pdf, portal limit 1024 KB)');
    expect(text).toContain('- Bank account number: Banking step');
    expect(text).not.toMatch(/https?:\/\//);
  });

  it('cuts huge values so the message stays within its size', () => {
    const text = buildPacket({ ...base, values: { blob: 'x'.repeat(200_000) } });
    expect(text.length).toBeLessThanOrEqual(PACKET_MAX_CHARS + 200);
    expect(text).toMatch(/more characters not sent/);
  });

  it('says the person did their step, with their note', () => {
    expect(carryOnMessage('  typed it  ')).toMatch(/Carry on.*Note from the person: typed it/);
    expect(carryOnMessage(undefined)).not.toMatch(/Note/);
  });

  it('reads the last JSON block of a reply', () => {
    const reply = 'Done.\n```json\n{"form":"x"}\n```\nThen:\n```json\n{"form":"gst-reg-01","arn":"AA2912260012345"}\n```';
    expect(lastJsonBlock(reply)).toEqual({ form: 'gst-reg-01', arn: 'AA2912260012345' });
    expect(lastJsonBlock('no block')).toBeNull();
    expect(lastJsonBlock('```json\nnot json\n```')).toBeNull();
  });

  it('reads a return result and drops what does not look right', () => {
    expect(readReturnResult({ arn: 'aa291226001234z', challan: '26122900012345', status: 'Filed' })).toEqual({
      arn: 'AA291226001234Z',
      challan: '26122900012345',
      status: 'Filed',
      filedOn: null,
    });
    expect(readReturnResult({ arn: '<script>' })).toBeNull();
    expect(readReturnResult(null)).toBeNull();
  });
});
