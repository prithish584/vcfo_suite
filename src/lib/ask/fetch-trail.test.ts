import { describe, expect, it } from 'vitest';
import { closeTrail, fetchDiagramEnabled, fetchSourceOf, fetchStepOf, fetchTrailFrom, fetchTrailText, startedStep } from './fetch-trail';
import { fetchTrailSchema } from '@/data/ask/schema';

describe('fetchSourceOf', () => {
  it('maps connector tools to their source', () => {
    expect(fetchSourceOf('searchClientFolder')).toBe('sharepoint');
    expect(fetchSourceOf('readClientFile')).toBe('sharepoint');
    expect(fetchSourceOf('searchMyMail')).toBe('outlook');
    expect(fetchSourceOf('listMyCalendar')).toBe('outlook');
    expect(fetchSourceOf('listZohoInvoices')).toBe('zoho');
    expect(fetchSourceOf('getTallyLedgers')).toBe('tally');
    expect(fetchSourceOf('listGstNotices')).toBe('gstzen');
    expect(fetchSourceOf('webSearch')).toBe('web');
    expect(fetchSourceOf('listTasks')).toBe('app');
  });

  it('leaves out tools that read nothing', () => {
    expect(fetchSourceOf('calculate')).toBeNull();
    expect(fetchSourceOf('render_answer')).toBeNull();
  });
});

describe('fetchStepOf', () => {
  it('keeps the count and the place, never the search words', () => {
    const step = fetchStepOf({ name: 'searchClientFolder', input: { company: 'WebPT', query: 'secret board pack' }, result: { company: 'WebPT', count: 3, files: [] } });
    expect(step).toMatchObject({ source: 'sharepoint', action: 'searched', status: 'done', place: 'WebPT' });
    expect(step?.what).toMatch(/^3 /);
    expect(JSON.stringify(step)).not.toContain('secret');
  });

  it('marks a connector that is off as failed with a short note', () => {
    const step = fetchStepOf({ name: 'searchMyMail', input: {}, result: JSON.stringify({ error: 'not_connected', message: 'x', connect: 'microsoft365' }) });
    expect(step).toMatchObject({ source: 'outlook', status: 'failed', note: 'Not connected', place: 'Your mailbox' });
  });

  it('starts a step as reading', () => {
    expect(startedStep('listZohoInvoices', {})).toMatchObject({ source: 'zoho', status: 'reading' });
  });
});

describe('fetchTrailFrom', () => {
  it('builds a done trail from tool records, or null when nothing was read', () => {
    const trail = fetchTrailFrom([
      { name: 'calculate', result: {} },
      { name: 'searchMyMail', input: {}, result: { count: 2, messages: [] } },
    ]);
    expect(trail?.done).toBe(true);
    expect(trail?.steps).toHaveLength(1);
    expect(fetchTrailFrom([{ name: 'calculate', result: {} }])).toBeNull();
  });

  it('reads as one sentence for screen readers', () => {
    const trail = closeTrail({ steps: [{ source: 'sharepoint', action: 'searched', what: '3 files', place: 'WebPT', status: 'done', note: null }] });
    expect(fetchTrailText(trail)).toBe('Read from SharePoint (3 files, WebPT).');
  });
});

describe('fetchDiagramEnabled', () => {
  it('is on unless switched off', () => {
    expect(fetchDiagramEnabled({})).toBe(true);
    expect(fetchDiagramEnabled({ ASK_FETCH_DIAGRAM: 'off' })).toBe(false);
  });
});

describe('the answer envelope', () => {
  it('takes a fetch trail and refuses a source it does not know', () => {
    const step = { source: 'zoho', action: 'listed', what: '4 invoices', place: null, status: 'done', note: null };
    expect(fetchTrailSchema.safeParse({ steps: [step], done: true }).success).toBe(true);
    expect(fetchTrailSchema.safeParse({ steps: [{ ...step, source: 'dropbox' }] }).success).toBe(false);
  });
});
