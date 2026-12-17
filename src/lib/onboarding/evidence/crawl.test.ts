import { describe, expect, it, vi } from 'vitest';
import { crawlEvidence, decideFolder, findEvidenceRoot } from './crawl';
import type { EvidenceListItem, FolderLister } from './types';

/**
 * A made-up client tree in the firm's layout. Folders are nested objects; a file is a number (its
 * size). Ids are the path, so a test can see exactly what was listed.
 */
type Tree = { [name: string]: Tree | number };

const TREE: Tree = {
  'Acme (Acme Widgets Private Limited)': {
    'Acme - Incorporation': { 'COI.pdf': 10 },
    'Acme - VCFO': {
      MIS: { 'MIS Apr 2026.xlsx': 5 },
      'Statutory Payments & Filings': {
        'Compliance_Acme_05012026_.xlsx': 40,
        GST: {
          'GSTR 3B': {
            '4. FY 2025-26': { '12.March': { 'GSTR3B_29ABCDE1234F1Z5_032026.pdf': 7 } },
            '5. FY 2026-27': {
              '1.April': { 'GSTR3B_29ABCDE1234F1Z5_042026.pdf': 7, 'PMT-06 Challan.pdf': 3, 'Thumbs.db': 1 },
              '2.May': { 'GSTR3B_29ABCDE1234F1Z5_052026.pdf': 7 },
              '10.January': {},
            },
          },
          'GST as per Books': { '5. FY 2026-27': { '1.April': { 'GST as per Books April.xlsx': 12 } } },
        },
        'TDS & TCS': {
          '5. FY 2026-27': {
            '1.April': { 'ITNS 281 Challan.pdf': 4 },
            Returns: { '24Q Q4 ack.pdf': 2 },
          },
          'Old challans': { 'challan.pdf': 4 },
        },
        PF: { '04. Apr 2026': { 'ECR.txt': 1 }, '03. Mar 2026': { 'ECR.txt': 1 }, April: { 'stray.pdf': 1 } },
        MSME: { 'MSME-1 Apr-Sep 2026.pdf': 2, 'MSME-1 Oct-Mar 2025.pdf': 2 },
      },
    },
  },
};

function lister(tree: Tree): { list: FolderLister; listed: string[] } {
  const listed: string[] = [];
  const byId = new Map<string, Tree>();
  const walk = (node: Tree, id: string) => {
    byId.set(id, node);
    for (const [name, child] of Object.entries(node)) if (typeof child !== 'number') walk(child, `${id}/${name}`);
  };
  walk(tree, 'root');
  const list: FolderLister = async (itemId) => {
    listed.push(itemId);
    const node = byId.get(itemId);
    if (!node) throw new Error(`no folder ${itemId}`);
    return Object.entries(node).map(([name, child]): EvidenceListItem => {
      const id = `${itemId}/${name}`;
      if (typeof child === 'number') {
        return { id, name, size: child, file: { mimeType: 'application/pdf' }, cTag: `c-${name}`, lastModifiedDateTime: '2026-06-01T10:00:00Z', webUrl: `https://sp.example/${encodeURIComponent(name)}` };
      }
      return { id, name, size: 0, folder: { childCount: Object.keys(child).length } };
    });
  };
  return { list, listed };
}

const CLIENT_ID = 'root/Acme (Acme Widgets Private Limited)';
const ROOT_ID = `${CLIENT_ID}/Acme - VCFO/Statutory Payments & Filings`;

describe('findEvidenceRoot', () => {
  it('finds the statutory folder inside the "- VCFO" folder', async () => {
    const { list } = lister(TREE);
    const root = await findEvidenceRoot(list, 'drive-1', { id: CLIENT_ID, name: 'Acme (Acme Widgets Private Limited)' });
    expect(root).toEqual({
      ok: true,
      driveId: 'drive-1',
      itemId: ROOT_ID,
      name: 'Statutory Payments & Filings',
      path: 'Acme (Acme Widgets Private Limited)/Acme - VCFO/Statutory Payments & Filings',
      webUrl: null,
    });
  });

  it('says which folder is missing', async () => {
    const noVcfo = lister({ Client: { 'Client - GST and IDT': {} } });
    expect(await findEvidenceRoot(noVcfo.list, 'd', { id: 'root/Client', name: 'Client' })).toEqual({
      ok: false,
      reason: 'no_vcfo_folder',
      candidates: ['Client - GST and IDT'],
    });
    const noStatutory = lister({ Client: { 'Client - VCFO': { MIS: {} } } });
    expect(await findEvidenceRoot(noStatutory.list, 'd', { id: 'root/Client', name: 'Client' })).toMatchObject({
      ok: false,
      reason: 'no_statutory_folder',
      candidates: ['Client - VCFO/MIS'],
    });
  });

  it('accepts "and" for "&" and a singular word', async () => {
    const { list } = lister({ Client: { 'Client – VCFO': { 'Statutory Payment and Filing': {} } } });
    expect(await findEvidenceRoot(list, 'd', { id: 'root/Client', name: 'Client' })).toMatchObject({ ok: true, name: 'Statutory Payment and Filing' });
  });

  it('accepts an underscore before VCFO and a "Statutory Compliances" folder', async () => {
    const { list } = lister({
      Acumatica: { Acumatica_VCFO: { 'Statutory Compliances': {}, Registrations: {} }, 'Acumatica ROC': {} },
    });
    expect(await findEvidenceRoot(list, 'd', { id: 'root/Acumatica', name: 'Acumatica' })).toMatchObject({
      ok: true,
      name: 'Statutory Compliances',
      path: 'Acumatica/Acumatica_VCFO/Statutory Compliances',
    });
  });

  it('still ignores folders that only mention VCFO or statutory work', async () => {
    const { list } = lister({ Client: { 'VCFO Suite': {}, 'Client VCFO': { 'Statutory Registers': {}, 'Statutory Audit': {} } } });
    expect(await findEvidenceRoot(list, 'd', { id: 'root/Client', name: 'Client' })).toMatchObject({
      ok: false,
      reason: 'no_statutory_folder',
    });
  });
});

describe('decideFolder', () => {
  const top = { fyStart: null, dated: false };
  it('walks financial years and months from the track-from month only', () => {
    expect(decideFolder('5. FY 2026-27', top, '2026-04-01')).toEqual({ walk: true, ctx: { fyStart: 2026, dated: true } });
    expect(decideFolder('4. FY 2025-26', top, '2026-04-01')).toEqual({ walk: false, reason: 'before_track_from' });
    const fy = { fyStart: 2026, dated: true };
    expect(decideFolder('1.April', fy, '2026-06')).toEqual({ walk: false, reason: 'before_track_from' });
    expect(decideFolder('3.June', fy, '2026-06')).toMatchObject({ walk: true });
    expect(decideFolder('Q1', fy, '2026-07')).toEqual({ walk: false, reason: 'before_track_from' });
    expect(decideFolder('Q2', fy, '2026-07')).toMatchObject({ walk: true });
    expect(decideFolder('April', top, '2026-04')).toEqual({ walk: false, reason: 'month_without_year' });
    expect(decideFolder('GST', top, '2026-04')).toEqual({ walk: true, ctx: top });
  });
});

describe('crawlEvidence', () => {
  it('lists only the files of dated folders on or after the track-from month', async () => {
    const { list, listed } = lister(TREE);
    const result = await crawlEvidence({ list, root: { driveId: 'drive-1', itemId: ROOT_ID }, trackFrom: '2026-04-01' });

    expect(result.files.map((f) => f.path)).toEqual([
      'GST/GST as per Books/5. FY 2026-27/1.April/GST as per Books April.xlsx',
      'GST/GSTR 3B/5. FY 2026-27/1.April/GSTR3B_29ABCDE1234F1Z5_042026.pdf',
      'GST/GSTR 3B/5. FY 2026-27/1.April/PMT-06 Challan.pdf',
      'GST/GSTR 3B/5. FY 2026-27/2.May/GSTR3B_29ABCDE1234F1Z5_052026.pdf',
      'MSME/MSME-1 Apr-Sep 2026.pdf',
      'PF/04. Apr 2026/ECR.txt',
      'TDS & TCS/5. FY 2026-27/1.April/ITNS 281 Challan.pdf',
      'TDS & TCS/5. FY 2026-27/Returns/24Q Q4 ack.pdf',
    ]);
    const challan = result.files.find((f) => f.name === 'PMT-06 Challan.pdf')!;
    expect(challan).toEqual({
      driveId: 'drive-1',
      itemId: `${ROOT_ID}/GST/GSTR 3B/5. FY 2026-27/1.April/PMT-06 Challan.pdf`,
      path: 'GST/GSTR 3B/5. FY 2026-27/1.April/PMT-06 Challan.pdf',
      name: 'PMT-06 Challan.pdf',
      size: 3,
      lastModified: '2026-06-01T10:00:00Z',
      cTag: 'c-PMT-06 Challan.pdf',
      webUrl: 'https://sp.example/PMT-06%20Challan.pdf',
    });

    // FY 2025-26 and March 2026 are never opened.
    expect(listed.some((id) => id.includes('FY 2025-26'))).toBe(false);
    expect(listed.some((id) => id.includes('03. Mar 2026'))).toBe(false);
    expect(result.skipped).toEqual(
      expect.arrayContaining([
        { path: 'GST/GSTR 3B/4. FY 2025-26', type: 'folder', reason: 'before_track_from' },
        { path: 'PF/03. Mar 2026', type: 'folder', reason: 'before_track_from' },
        { path: 'PF/April', type: 'folder', reason: 'month_without_year' },
        { path: 'Compliance_Acme_05012026_.xlsx', type: 'file', reason: 'undated' },
        { path: 'TDS & TCS/Old challans/challan.pdf', type: 'file', reason: 'undated' },
        { path: 'MSME/MSME-1 Oct-Mar 2025.pdf', type: 'file', reason: 'before_track_from' },
        { path: 'GST/GSTR 3B/5. FY 2026-27/1.April/Thumbs.db', type: 'file', reason: 'not_a_file' },
      ]),
    );
    expect(result.skippedCount).toBe(result.skipped.length);
    expect(result.truncated).toBe(false);
  });

  it('moves the floor with the track-from month', async () => {
    const { list } = lister(TREE);
    const result = await crawlEvidence({ list, root: { driveId: 'd', itemId: ROOT_ID }, trackFrom: '2026-05' });
    const paths = result.files.map((f) => f.path);
    expect(paths).toContain('GST/GSTR 3B/5. FY 2026-27/2.May/GSTR3B_29ABCDE1234F1Z5_052026.pdf');
    expect(paths.some((p) => p.includes('1.April'))).toBe(false);
    expect(paths).not.toContain('PF/04. Apr 2026/ECR.txt');
  });

  it('stops at the file limit and says so', async () => {
    const { list } = lister(TREE);
    const result = await crawlEvidence({ list, root: { driveId: 'd', itemId: ROOT_ID }, trackFrom: '2026-04', limits: { maxFiles: 2 } });
    expect(result.files).toHaveLength(2);
    expect(result.truncated).toBe(true);
    expect(result.skipped.some((s) => s.reason === 'limit')).toBe(true);
  });

  it('lists sibling folders at the same time, at most `concurrency` at once', async () => {
    const { list: inner } = lister(TREE);
    let running = 0;
    let peak = 0;
    const list: FolderLister = async (id) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running -= 1;
      return inner(id);
    };
    const spy = vi.fn(list);
    await crawlEvidence({ list: spy, root: { driveId: 'd', itemId: ROOT_ID }, trackFrom: '2026-04', limits: { concurrency: 2 } });
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(2);
  });

  it('stops with the first listing error, so a failed Graph call is never read as an empty folder', async () => {
    const { list: inner } = lister(TREE);
    const list: FolderLister = async (id) => {
      if (id.endsWith('/PF')) throw new Error('graph_403');
      return inner(id);
    };
    await expect(crawlEvidence({ list, root: { driveId: 'd', itemId: ROOT_ID }, trackFrom: '2026-04' })).rejects.toThrow('graph_403');
  });

  it('lists insurance with no date, and still leaves out other undated files', async () => {
    const tree: Tree = {
      Root: {
        Insurance: { 'GMC policy.pdf': 3, 'GPA 2025-26': { 'policy.pdf': 2 } },
        'Old challans': { 'challan.pdf': 4 },
      },
    };
    const { list } = lister(tree);
    const result = await crawlEvidence({ list, root: { driveId: 'd', itemId: 'root/Root' }, trackFrom: '2026-04' });
    expect(result.files.map((f) => f.path)).toEqual(['Insurance/GMC policy.pdf']);
    expect(result.skipped).toEqual(
      expect.arrayContaining([
        { path: 'Old challans/challan.pdf', type: 'file', reason: 'undated' },
        { path: 'Insurance/GPA 2025-26', type: 'folder', reason: 'before_track_from' },
      ]),
    );
  });

  it('refuses a bad track-from month', async () => {
    const { list } = lister(TREE);
    await expect(crawlEvidence({ list, root: { driveId: 'd', itemId: ROOT_ID }, trackFrom: 'April' })).rejects.toThrow('invalid track-from month');
  });
});
