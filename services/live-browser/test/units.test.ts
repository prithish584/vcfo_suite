import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { OnceSet, signBody, signViewerToken, verifyBody, verifyViewerToken } from '../../../src/lib/live-browser/contract';
import { approvedFieldsFor } from '../../../src/lib/live-browser/approval-table';
import { cdpCommandFor, isInput, parseClientMessage } from '../src/input';
import { buildApproval, sha256, unapproved, withoutTypeOnPortal } from '../src/approval';
import { fieldViews, summarise } from '../src/status';
import { normalizeRecipe } from '../../../extensions/vcfo-assist/src/recipes/normalize';
import { PROFILE } from './fixtures';
import type { FieldOutcome, Run } from '../../../extensions/vcfo-assist/src/shared/types';

const here = path.dirname(fileURLToPath(import.meta.url));
const SECRET = 'test-secret-that-is-long-enough-0123456789';
const SID = '11111111-2222-4333-8444-555555555555';
const signed = JSON.parse(readFileSync(path.join(here, '../../../extensions/vcfo-assist/src/recipes/bundled.json'), 'utf8')).recipes['spice-a'];


describe('contract signatures', () => {
  it('verifies a body it signed and refuses a changed, stale or unsigned one', () => {
    const body = JSON.stringify({ sessionId: SID });
    const now = 1_800_000_000;
    const header = signBody(SECRET, body, now);
    expect(verifyBody(SECRET, header, body, now + 10)).toBe(true);
    expect(verifyBody(SECRET, header, body.replace('1111', '9999'), now)).toBe(false);
    expect(verifyBody(SECRET, header, body, now + 301)).toBe(false);
    expect(verifyBody('another-secret-that-is-long-enough-012345', header, body, now)).toBe(false);
    expect(verifyBody(SECRET, null, body, now)).toBe(false);
    expect(verifyBody(SECRET, 't=abc,v1=zz', body, now)).toBe(false);
  });

  it('refuses a replayed body and a body without a nonce (LB-11)', () => {
    const body = JSON.stringify({ sessionId: SID });
    const now = 1_800_000_000;
    const seen = new OnceSet();
    const header = signBody(SECRET, body, now);
    expect(header).toMatch(/^t=\d+,n=[0-9a-f]{32},v1=[0-9a-f]{64}$/);
    expect(verifyBody(SECRET, header, body, now, seen)).toBe(true);
    // The same signed request a second time, within the five minutes, is a replay.
    expect(verifyBody(SECRET, header, body, now + 5, seen)).toBe(false);
    // Two requests with the same body get different nonces, so both pass.
    expect(verifyBody(SECRET, signBody(SECRET, body, now), body, now, seen)).toBe(true);
    // A header without a nonce (the old format) is refused.
    const old = `t=${now},v1=${createHmac('sha256', SECRET).update(`${now}.${body}`).digest('hex')}`;
    expect(verifyBody(SECRET, old, body, now)).toBe(false);
    // A changed nonce breaks the signature.
    expect(verifyBody(SECRET, header.replace(/n=[0-9a-f]{4}/, 'n=ffff'), body, now)).toBe(false);
  });

  it('lets a claim be released, so a failed use can be tried again', () => {
    const set = new OnceSet();
    expect(set.claim('t', 100, 50)).toBe(true);
    expect(set.claim('t', 100, 50)).toBe(false);
    set.release('t');
    expect(set.claim('t', 100, 50)).toBe(true);
  });

  it('keeps a once-set bounded and lets entries expire', () => {
    const set = new OnceSet(2);
    expect(set.claim('a', 100, 50)).toBe(true);
    expect(set.claim('a', 100, 60)).toBe(false);
    expect(set.claim('b', 100, 60)).toBe(true);
    // Full of unexpired entries: refuse rather than forget one.
    expect(set.claim('c', 100, 60)).toBe(false);
    // Once they expire, room is made again and an expired value may be claimed afresh.
    expect(set.claim('c', 300, 200)).toBe(true);
    expect(set.claim('a', 300, 200)).toBe(true);
  });

  it('binds a viewer token to one session, one user, one role and a short life', () => {
    const now = 1_800_000_000;
    const token = signViewerToken(SECRET, { sid: SID, uid: 'user-1', role: 'watch' }, now);
    expect(verifyViewerToken(SECRET, token, SID, now + 60)).toMatchObject({ sid: SID, uid: 'user-1', role: 'watch' });
    expect(verifyViewerToken(SECRET, token, '99999999-2222-4333-8444-555555555555', now)).toBeNull();
    expect(verifyViewerToken(SECRET, token, SID, now + 121)).toBeNull();
    const [payload] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ v: 1, sid: SID, uid: 'user-1', role: 'act', exp: now + 100 })).toString('base64url');
    expect(verifyViewerToken(SECRET, `${forged}.${token.split('.')[1]}`, SID, now)).toBeNull();
    expect(verifyViewerToken(SECRET, `${payload}.`, SID, now)).toBeNull();
  });

  it('refuses a signature that only decodes to the same bytes (LB-12 follow-up)', () => {
    const now = 1_800_000_000;
    const token = signViewerToken(SECRET, { sid: SID, uid: 'user-1', role: 'act' }, now);
    const [payload, sig] = token.split('.') as [string, string];
    // Base64 decoding ignores padding and stray characters; each of these decodes to the same MAC.
    for (const variant of [`${sig}=`, `${sig}==`, `${sig}!`, `${sig} `, `${sig.slice(0, -1)}${sig.slice(-1) === 'A' ? 'B' : 'A'}`]) {
      expect(verifyViewerToken(SECRET, `${payload}.${variant}`, SID, now)).toBeNull();
    }
    expect(verifyViewerToken(SECRET, token, SID, now)).not.toBeNull();
  });

  it('gives each token its own random id, even two signed in the same second for the same person', () => {
    const now = 1_800_000_000;
    const a = verifyViewerToken(SECRET, signViewerToken(SECRET, { sid: SID, uid: 'user-1', role: 'watch' }, now), SID, now)!;
    const b = verifyViewerToken(SECRET, signViewerToken(SECRET, { sid: SID, uid: 'user-1', role: 'watch' }, now), SID, now)!;
    expect(a.jti).toMatch(/^[0-9a-f]{32}$/);
    expect(a.jti).not.toBe(b.jti);
  });

  it('refuses a token without an id, and carries the Suite control mark', () => {
    const now = 1_800_000_000;
    const payload = Buffer.from(JSON.stringify({ v: 1, sid: SID, uid: 'u', role: 'act', exp: now + 60 })).toString('base64url');
    const sig = createHmac('sha256', SECRET).update(`viewer.${payload}`).digest('base64url');
    expect(verifyViewerToken(SECRET, `${payload}.${sig}`, SID, now)).toBeNull();
    const suite = signViewerToken(SECRET, { sid: SID, uid: 'u', role: 'act', via: 'suite' }, now);
    expect(verifyViewerToken(SECRET, suite, SID, now)).toMatchObject({ via: 'suite' });
    expect(verifyViewerToken(SECRET, signViewerToken(SECRET, { sid: SID, uid: 'u', role: 'act' }, now), SID, now)?.via).toBeUndefined();
  });
});

describe('viewer input', () => {
  const vp = { w: 1280, h: 800 };
  it('accepts the contract shapes, clamps numbers and drops anything else', () => {
    expect(parseClientMessage(JSON.stringify({ t: 'mouse', type: 'mousePressed', x: 5000, y: -3, button: 'left', clickCount: 1 }), vp)).toMatchObject({ x: 1280, y: 0 });
    expect(parseClientMessage(JSON.stringify({ t: 'mouse', type: 'evil', x: 1, y: 1 }), vp)).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'key', type: 'keyDown', key: 'a', text: 'a' }), vp)).toMatchObject({ key: 'a', text: 'a' });
    expect(parseClientMessage(JSON.stringify({ t: 'text', text: 'x'.repeat(1001) }), vp)).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'event', event: 'SUBMIT' }), vp)).toBeNull();
    expect(parseClientMessage('not json', vp)).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'eval', code: 'alert(1)' }), vp)).toBeNull();
  });

  it('tells input from control, so a watch viewer can pause but not type', () => {
    expect(isInput({ t: 'key', type: 'keyDown', key: 'a' })).toBe(true);
    expect(isInput({ t: 'text', text: 'a' })).toBe(true);
    expect(isInput({ t: 'pause' })).toBe(false);
    expect(isInput({ t: 'event', event: 'CONFIRM_FILL' })).toBe(false);
  });

  it('maps to CDP input commands only', () => {
    expect(cdpCommandFor({ t: 'key', type: 'keyDown', key: 'a', text: 'a', keyCode: 65 })).toMatchObject({ method: 'Input.dispatchKeyEvent', params: { type: 'keyDown', text: 'a' } });
    expect(cdpCommandFor({ t: 'key', type: 'keyDown', key: 'Tab', keyCode: 9 })).toMatchObject({ params: { type: 'rawKeyDown', windowsVirtualKeyCode: 9 } });
    expect(cdpCommandFor({ t: 'text', text: 'hello' })).toEqual({ method: 'Input.insertText', params: { text: 'hello' } });
    expect(cdpCommandFor({ t: 'wheel', x: 1, y: 2, dx: 0, dy: 100 })?.params).toMatchObject({ type: 'mouseWheel', deltaY: 100 });
    expect(cdpCommandFor({ t: 'pause' })).toBeNull();
  });
});

describe('G13 approval', () => {
  const recipe = normalizeRecipe(signed.recipe);
  const all = approvedFieldsFor(signed.recipe, PROFILE);

  it('covers the approved fields, by key and value hash', () => {
    const approval = buildApproval(signed.recipe, PROFILE, all);
    expect(approval.get('company.proposedNames[0]')).toBe(sha256('Orbit Labs Private Limited'));
    expect(approval.has('company.nameSignificance')).toBe(false);
    const planned: FieldOutcome[] = [{ key: 'company.proposedNames[0]', label: 'I.', status: 'planned', tier: 'T0', value: 'Orbit Labs Private Limited' }];
    expect(unapproved(planned, approval)).toBeNull();
  });

  it('approves nothing without an approval list (LB-05)', () => {
    expect(buildApproval(signed.recipe, PROFILE, []).size).toBe(0);
    expect(buildApproval(signed.recipe, PROFILE, undefined).size).toBe(0);
    const planned: FieldOutcome[] = [{ key: 'company.class', label: 'Class', status: 'planned', tier: 'T0', value: 'Private' }];
    expect(unapproved(planned, buildApproval(signed.recipe, PROFILE, undefined))).toEqual(['Class']);
  });

  it('drops a field whose value changed after Fill now (LB-05)', () => {
    // The person saw "Private"; the profile the broker fills with now says "Public".
    const changed = { company: { ...PROFILE.company, class: 'Public' } };
    const approval = buildApproval(signed.recipe, changed, all);
    expect(approval.has('company.class')).toBe(false);
    expect(approval.has('company.type')).toBe(true);
    expect(unapproved([{ key: 'company.class', label: 'Class', status: 'planned', tier: 'T0', value: 'Public' }], approval)).toEqual(['Class']);
  });

  it('ignores malformed approval entries', () => {
    const bad = [{ key: 'company.class', valueSha256: 'nothex' }, { key: 5, valueSha256: sha256('Private') }, null] as never;
    expect(buildApproval(signed.recipe, PROFILE, bad).size).toBe(0);
  });

  it('waits for the person on a changed value, a field outside the approval or an AI heal', () => {
    const approval = buildApproval(signed.recipe, PROFILE, all.filter((a) => a.key === 'company.type'));
    expect(unapproved([{ key: 'company.type', label: 'Type', status: 'planned', tier: 'T0', value: 'Nidhi Company' }], approval)).toEqual(['Type']);
    expect(unapproved([{ key: 'company.class', label: 'Class', status: 'planned', tier: 'T0', value: 'Private' }], approval)).toEqual(['Class']);
    expect(unapproved([{ key: 'company.type', label: 'Type', status: 'planned', tier: 'T3', value: 'New Company (Others)' }], approval)).toEqual(['Type']);
  });

  it('drops the fields the person types on the portal from the profile the engine sees', () => {
    const out = withoutTypeOnPortal(PROFILE, recipe, ['company.nicCode', 'company.proposedNames[1]']) as typeof PROFILE;
    expect(out.company.nicCode).toBeUndefined();
    expect(out.company.proposedNames[0]).toBe('Orbit Labs Private Limited');
    expect(out.company.proposedNames[1]).toBeUndefined();
    expect(PROFILE.company.nicCode).toBe('62011');
  });

  it('never deletes from Object.prototype and drops keys the recipe does not hold (LB-03)', () => {
    const keys = ['__proto__.hasOwnProperty', 'constructor.prototype.toString', 'company.__proto__.valueOf', 'company.class', 'company.type'];
    const before = Object.getOwnPropertyNames(Object.prototype).sort();
    const saved = Object.getOwnPropertyDescriptors(Object.prototype);
    try {
      const out = withoutTypeOnPortal(PROFILE, recipe, keys) as typeof PROFILE;
      expect(Object.getOwnPropertyNames(Object.prototype).sort()).toEqual(before);
      expect(typeof ({} as Record<string, unknown>).hasOwnProperty).toBe('function');
      // `company.class` and `company.type` are recipe fields, so they are still dropped.
      expect(out.company.class).toBeUndefined();
      expect(out.company.type).toBeUndefined();
      expect(out.company.nicCode).toBe('62011');
      // A key outside the recipe is ignored, even when it names a real profile path.
      const other = withoutTypeOnPortal({ ...PROFILE, extra: { x: 1 } }, recipe, ['extra.x']) as { extra: { x: number } };
      expect(other.extra.x).toBe(1);
    } finally {
      // Repair the prototype if the guard failed, so the other tests still run.
      Object.defineProperties(Object.prototype, saved);
    }
  });
});

describe('status mapping', () => {
  const run = (over: Partial<Run>): Run =>
    ({ id: 'r', engagementId: 'e', agentId: 'a', subAgentId: 's', recipeId: 'spice-a', recipeVersion: '1', portalTabId: 1, portalHost: '127.0.0.1', state: 'FILL', page: 0, fields: [], heals: [], refusals: [], aiCalls: 0, aiTokens: 0, log: [], startedAt: 0, updatedAt: 0, ...over }) as Run;

  it('names the human gate and the line for the banner', () => {
    expect(summarise(run({ state: 'WAIT_LOGIN', wait: { kind: 'login' } }))).toMatchObject({ status: 'your_turn', gate: 'LOGIN' });
    expect(summarise(run({ state: 'WAIT_SUBMIT_PAY', wait: { kind: 'certifier' } }))).toMatchObject({ gate: 'CERTIFIER' });
    expect(summarise(run({ state: 'WAIT_SUBMIT_PAY', wait: { kind: 'submit_pay' } }), { gates: [{ kind: 'SUBMIT', label: 'Submit' }] })).toMatchObject({ gate: 'SUBMIT' });
    expect(summarise(run({ state: 'FILL', fields: [{ key: 'a', label: 'A', status: 'filled' }, { key: 'b', label: 'B', status: 'planned' }] }))).toMatchObject({ status: 'running', fieldsDone: 1, fieldsTotal: 2 });
    expect(summarise(run({ state: 'DONE', srn: 'AB1234567' })).progressText).toContain('AB1234567');
    expect(summarise(run({ state: 'FILL' }), { unattended: true }).status).toBe('paused');
  });

  it('shows a value only in the confirm table', () => {
    const fields: FieldOutcome[] = [{ key: 'a', label: 'A', status: 'planned', value: 'secret-ish' }];
    expect(fieldViews(run({ fields }))[0]!.value).toBeUndefined();
    expect(fieldViews(run({ fields, wait: { kind: 'confirm' } }))[0]!.value).toBe('secret-ish');
  });
});
