import { afterEach, describe, expect, it, vi } from 'vitest';
import { readScreen, findControl, NAV_REF_ATTR } from './snapshot';
import { runBatch, type BatchDeps } from './run-batch';

/** A small page like the Filings page: a heading, a table, an Export menu that opens on pointerdown. */
function filingsPage() {
  document.body.innerHTML = `
    <aside id="ask-panel"><button>Send</button><p>Ask panel text</p></aside>
    <main>
      <h1>Filings</h1>
      <p>Showing This Month</p>
      <input aria-label="Search filings" type="search" />
      <input aria-label="Password" type="password" value="secret" />
      <table>
        <thead><tr><th>Client</th><th>Form</th><th>Due</th></tr></thead>
        <tbody>
          <tr><td>Acme Pvt Ltd</td><td>GSTR-3B</td><td>20 Dec <a href="/app/admin/compliances/filings/1">Open</a></td></tr>
        </tbody>
      </table>
      <button id="export" aria-haspopup="menu" data-state="closed">Export</button>
      <button id="save">Save</button>
      <button id="delete">Delete filing</button>
      <a href="https://example.com/x">Outside link</a>
    </main>`;
  const exportBtn = document.getElementById('export')!;
  exportBtn.addEventListener('pointerdown', () => {
    exportBtn.setAttribute('data-state', 'open');
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.innerHTML = '<div role="menuitem">Excel report</div><div role="menuitem">PDF report</div>';
    menu.querySelector('[role="menuitem"]')!.addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = 'blob:x';
      a.download = 'filings-this-month.xlsx';
      a.addEventListener('click', (e) => e.preventDefault());
      document.body.appendChild(a);
      a.click();
      a.remove();
      menu.remove();
    });
    document.body.appendChild(menu);
  });
  const saved = vi.fn();
  document.getElementById('save')!.addEventListener('click', saved);
  const deleted = vi.fn();
  document.getElementById('delete')!.addEventListener('click', deleted);
  return { saved, deleted };
}

function deps(over: Partial<BatchDeps> = {}): BatchDeps {
  return {
    open: vi.fn(async () => undefined),
    ask: vi.fn(async () => true),
    stopped: () => false,
    onStep: vi.fn(),
    pointAt: vi.fn(async () => undefined),
    settle: async () => undefined,
    ...over,
  };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('readScreen', () => {
  it('reads headings, the table and the controls with ids, and skips the Ask panel and secrets', () => {
    filingsPage();
    const text = readScreen();
    expect(text).toContain('# Filings');
    expect(text).toContain('Table (1 rows): Client | Form | Due');
    expect(text).toContain('Acme Pvt Ltd');
    expect(text).toMatch(/\[n\d+\] button "Export"/);
    expect(text).not.toContain('Ask panel text');
    expect(text).not.toContain('secret');
    expect(document.querySelector('#export')!.getAttribute(NAV_REF_ATTR)).toMatch(/^n\d+$/);
  });

  it('finds a control by its id, then by its name', () => {
    filingsPage();
    readScreen();
    const ref = document.querySelector('#export')!.getAttribute(NAV_REF_ATTR)!;
    expect(findControl(ref, 'Export')?.id).toBe('export');
    expect(findControl(undefined, 'export')?.id).toBe('export');
    expect(findControl(undefined, 'Nothing here')).toBeNull();
  });
});

describe('runBatch', () => {
  it('opens the Export menu, clicks Excel report and reports the download', async () => {
    filingsPage();
    const report = await runBatch(
      {
        batchId: 'b1',
        steps: [
          { toolUseId: 't1', step: { kind: 'click', label: 'Export' } },
          { toolUseId: 't2', step: { kind: 'click', label: 'Excel report' } },
        ],
      },
      deps(),
    );
    expect(report.results.map((r) => r.status)).toEqual(['done', 'done']);
    expect(report.results[1]!.download).toBe('filings-this-month.xlsx');
    expect(report.screen).toContain('# Filings');
  });

  it('never presses a delete, and skips the steps after it', async () => {
    const page = filingsPage();
    const report = await runBatch(
      {
        batchId: 'b2',
        steps: [
          { toolUseId: 't1', step: { kind: 'click', label: 'Delete filing' } },
          { toolUseId: 't2', step: { kind: 'click', label: 'Export' } },
        ],
      },
      deps(),
    );
    expect(report.results.map((r) => r.status)).toEqual(['refused', 'skipped']);
    expect(page.deleted).not.toHaveBeenCalled();
  });

  it('asks before a Save and does not press it on Don’t allow', async () => {
    const page = filingsPage();
    const ask = vi.fn(async () => false);
    const report = await runBatch({ batchId: 'b3', steps: [{ toolUseId: 't1', step: { kind: 'click', label: 'Save' } }] }, deps({ ask }));
    expect(ask).toHaveBeenCalledWith('Save');
    expect(report.results[0]!.status).toBe('declined');
    expect(page.saved).not.toHaveBeenCalled();
  });

  it('presses a Save once the person allows it', async () => {
    const page = filingsPage();
    const report = await runBatch({ batchId: 'b4', steps: [{ toolUseId: 't1', step: { kind: 'click', label: 'Save' } }] }, deps());
    expect(report.results[0]!.status).toBe('done');
    expect(page.saved).toHaveBeenCalledTimes(1);
  });

  it('refuses a link to another site and a password box', async () => {
    filingsPage();
    const report = await runBatch(
      {
        batchId: 'b5',
        steps: [{ toolUseId: 't1', step: { kind: 'click', label: 'Outside link' } }],
      },
      deps(),
    );
    expect(report.results[0]!.status).toBe('refused');
    const typed = await runBatch({ batchId: 'b6', steps: [{ toolUseId: 't1', step: { kind: 'type', label: 'Password', text: 'x' } }] }, deps());
    expect(typed.results[0]!.status).toBe('refused');
  });

  it('types into a search box', async () => {
    filingsPage();
    const report = await runBatch({ batchId: 'b7', steps: [{ toolUseId: 't1', step: { kind: 'type', label: 'Search filings', text: 'Acme' } }] }, deps());
    expect(report.results[0]!.status).toBe('done');
    expect((document.querySelector('input[type="search"]') as HTMLInputElement).value).toBe('Acme');
  });

  it('skips every step once the person pressed Stop', async () => {
    filingsPage();
    const report = await runBatch({ batchId: 'b8', steps: [{ toolUseId: 't1', step: { kind: 'read' } }] }, deps({ stopped: () => true }));
    expect(report.results[0]!.status).toBe('skipped');
  });
});
