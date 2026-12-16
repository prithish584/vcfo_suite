import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/db/repositories/sharepoint-mirrors', () => ({
  systemClaimMirror: vi.fn(),
  systemFindMirroredCopy: vi.fn(),
  systemLinkClientFolder: vi.fn(),
  systemMirrorDone: vi.fn(),
  systemMirrorNeedsFolder: vi.fn(),
  systemMirrorRetryLater: vi.fn(),
  systemMirrorSkipped: vi.fn(),
}));
vi.mock('@/storage/s3', () => ({ getObjectBuffer: vi.fn() }));

import { GraphError, type DriveItem } from './graph';
import { mirrorOne, resetMirrorRootCache, type MirrorDeps } from './mirror-run';
import type { MirrorJobProject, MirrorJobRow } from '@/db/repositories/sharepoint-mirrors';

/** A tiny fake SharePoint: folders by id, each with children. */
function fakeSharepoint() {
  const tree: Record<string, DriveItem[]> = {
    root: [
      { id: 'c-anschem', name: 'Anschem (Anschem India Private Limited)', size: 0, folder: {} },
      { id: 'c-acu', name: 'Acumatica India Private Limited', size: 0, folder: {} },
      { id: 'c-kes1', name: 'Kestrel Analytics', size: 0, folder: {} },
      { id: 'c-kes2', name: 'Kestrel Analytics LLP', size: 0, folder: {} },
    ],
    'c-anschem': [
      { id: 's-vcfo', name: 'Anschem - VCFO', size: 0, folder: {} },
      { id: 's-cosec', name: 'Anschem - Cosec', size: 0, folder: {} },
      { id: 's-gst', name: 'Anschem - GST and IDT', size: 0, folder: {} },
    ],
    's-vcfo': [{ id: 't-bank', name: 'Bank Statements', size: 0, folder: {} }],
    's-cosec': [{ id: 't-bm', name: 'Board Meeting', size: 0, folder: {} }],
    'c-acu': [{ id: 's-acu-roc', name: 'Acumatica_ROC', size: 0, folder: {} }],
    's-acu-roc': [{ id: 't-incorp', name: 'Incorp Docs', size: 0, folder: {} }],
  };
  const uploads: Array<{ parent: string; path: string; bytes: number }> = [];
  const graph = {
    siteDrives: vi.fn(async () => ({ defaultId: 'drive-default', drives: [{ id: 'drive-sf', name: 'SteadFast' }] })),
    itemByPath: vi.fn(async (_a: string, driveId: string, path: string) => {
      if (driveId === 'drive-sf' && path === 'Clients') return { id: 'root', name: 'Clients', size: 0, folder: {} } as DriveItem;
      throw new GraphError('graph_404', 404);
    }),
    listChildren: vi.fn(async (_a: string, _d: string, id: string) => {
      if (!(id in tree)) throw new GraphError('graph_404', 404);
      return tree[id]!;
    }),
    upload: vi.fn(async (_a: string, _d: string, parent: string, path: string, bytes: Uint8Array) => {
      uploads.push({ parent, path, bytes: bytes.byteLength });
      const name = path.split('/').pop()!;
      return { id: `item-${uploads.length}`, name, size: bytes.byteLength, webUrl: `https://sp.example/${encodeURI(path)}` } as DriveItem;
    }),
  };
  return { tree, uploads, graph };
}

function row(over: Partial<MirrorJobRow> = {}): MirrorJobRow {
  return {
    id: 'row-1',
    engagementId: 'eng-1',
    area: 'request',
    s3Key: 'engagement-documents/eng-1/requests/r1/stmt.pdf',
    fileName: 'stmt.pdf',
    contentType: 'application/pdf',
    sizeBytes: 3,
    sha256: null,
    label: 'Bank statements',
    periodDate: '2026-12-10',
    detail: null,
    status: 'queued',
    attempts: 1,
    nextAttemptAt: null,
    targetPath: null,
    driveId: null,
    itemId: null,
    webUrl: null,
    error: null,
    queuedBy: null,
    createdAt: new Date('2026-12-16T05:00:00Z'),
    updatedAt: new Date('2026-12-16T05:00:00Z'),
    doneAt: null,
    ...over,
  };
}

const project = (over: Partial<MirrorJobProject> = {}): MirrorJobProject => ({
  companyName: 'Anschem India Private Limited',
  isDemo: false,
  driveId: null,
  folderId: null,
  folderName: null,
  ...over,
});

function deps(sp: ReturnType<typeof fakeSharepoint>, r: MirrorJobRow, p: MirrorJobProject, over: Partial<MirrorDeps> = {}): MirrorDeps {
  return {
    enabled: () => true,
    token: async () => 'app-token',
    forgetToken: vi.fn(),
    readObject: vi.fn(async () => Buffer.from('pdf')),
    graph: sp.graph,
    claim: vi.fn(async () => ({ row: r, project: p })),
    done: vi.fn(async () => undefined),
    needsFolder: vi.fn(async () => undefined),
    skipped: vi.fn(async () => undefined),
    retryLater: vi.fn(async () => 'queued' as const),
    findCopy: vi.fn(async () => null),
    linkFolder: vi.fn(async () => undefined),
    now: () => 1_000,
    ...over,
  };
}

beforeEach(() => {
  process.env.SHAREPOINT_SITE_URL = 'https://steadfast.sharepoint.com/sites/steadfast_files';
  process.env.SHAREPOINT_CLIENTS_PATH = 'SteadFast/Clients';
  resetMirrorRootCache();
});

afterEach(() => {
  delete process.env.SHAREPOINT_SITE_URL;
  delete process.env.SHAREPOINT_CLIENTS_PATH;
});

describe('mirrorOne', () => {
  it('finds the client folder by name, links it and saves under the service and topic', async () => {
    const sp = fakeSharepoint();
    const d = deps(sp, row(), project());
    expect(await mirrorOne('row-1', d)).toBe('done');
    expect(d.linkFolder).toHaveBeenCalledWith('eng-1', { driveId: 'drive-sf', folderId: 'c-anschem', folderName: 'Anschem (Anschem India Private Limited)' });
    expect(sp.uploads).toEqual([{ parent: 'c-anschem', path: 'Anschem - VCFO/Client Uploads/FY 2026-27/2026-12 Dec/Bank statements/stmt.pdf', bytes: 3 }]);
    expect(d.done).toHaveBeenCalledWith('row-1', expect.objectContaining({ itemId: 'item-1', driveId: 'drive-sf', targetPath: 'Anschem - VCFO/Client Uploads/FY 2026-27/2026-12 Dec/Bank statements/stmt.pdf' }));
  });

  it('uses the linked folder and the firm topic folder that is already there', async () => {
    const sp = fakeSharepoint();
    const r = row({ area: 'board_meeting', label: '2026-12-16', fileName: 'MoM.pdf' });
    const d = deps(sp, r, project({ driveId: 'drive-sf', folderId: 'c-anschem', folderName: 'Anschem' }));
    expect(await mirrorOne('row-1', d)).toBe('done');
    expect(sp.graph.siteDrives).not.toHaveBeenCalled();
    expect(d.linkFolder).not.toHaveBeenCalled();
    expect(sp.uploads[0]!.path).toBe('Anschem - Cosec/Board Meeting/FY 2026-27/2026-12-16/MoM.pdf');
  });

  it('saves incorporation documents in the ROC folder of an underscore-named client', async () => {
    const sp = fakeSharepoint();
    const r = row({ area: 'milestone', label: 'MOA', fileName: 'MOA.pdf', periodDate: null });
    const d = deps(sp, r, project({ companyName: 'Acumatica India Pvt Ltd' }));
    expect(await mirrorOne('row-1', d)).toBe('done');
    expect(sp.uploads[0]).toMatchObject({ parent: 'c-acu', path: 'Acumatica_ROC/Incorp Docs/MOA/MOA.pdf' });
  });

  it('falls back to VCFO Suite Uploads when the client has no matching service folder', async () => {
    const sp = fakeSharepoint();
    const r = row({ area: 'mis', label: null, fileName: 'TB.xlsx' });
    const d = deps(sp, r, project({ companyName: 'Acumatica India Private Limited' }));
    expect(await mirrorOne('row-1', d)).toBe('done');
    expect(sp.uploads[0]!.path).toBe('VCFO Suite Uploads/MIS/FY 2026-27/2026-12 Dec/TB.xlsx');
  });

  it('parks the row when more than one folder matches, and uploads nothing', async () => {
    const sp = fakeSharepoint();
    const d = deps(sp, row(), project({ companyName: 'Kestrel Analytics Pvt Ltd' }));
    expect(await mirrorOne('row-1', d)).toBe('needs_folder');
    expect(d.needsFolder).toHaveBeenCalledWith('row-1', expect.stringContaining('More than one'));
    expect(sp.uploads).toHaveLength(0);
  });

  it('parks the row when no folder matches', async () => {
    const sp = fakeSharepoint();
    const d = deps(sp, row(), project({ companyName: 'Zephyr Robotics Private Limited' }));
    expect(await mirrorOne('row-1', d)).toBe('needs_folder');
    expect(d.needsFolder).toHaveBeenCalledWith('row-1', expect.stringContaining('No SharePoint client folder'));
  });

  it('parks the row when the linked folder is gone', async () => {
    const sp = fakeSharepoint();
    const d = deps(sp, row(), project({ driveId: 'drive-sf', folderId: 'deleted', folderName: 'Old' }));
    expect(await mirrorOne('row-1', d)).toBe('needs_folder');
    expect(d.needsFolder).toHaveBeenCalledWith('row-1', expect.stringContaining('is gone'));
  });

  it('does not upload the same bytes twice to the same folder', async () => {
    const sp = fakeSharepoint();
    const d = deps(sp, row(), project(), {
      findCopy: vi.fn(async () => ({ id: 'row-0', driveId: 'drive-sf', itemId: 'item-0', webUrl: 'https://sp.example/x', targetPath: 'a/stmt.pdf' })),
    });
    expect(await mirrorOne('row-1', d)).toBe('duplicate');
    expect(sp.uploads).toHaveLength(0);
    expect(d.done).toHaveBeenCalledWith('row-1', expect.objectContaining({ duplicateOf: 'row-0', itemId: 'item-0' }));
  });

  it('skips a file that is gone from S3, and a demo project', async () => {
    const sp = fakeSharepoint();
    const gone = deps(sp, row(), project(), { readObject: vi.fn(async () => null) });
    expect(await mirrorOne('row-1', gone)).toBe('skipped');
    const demo = deps(sp, row(), project({ isDemo: true }));
    expect(await mirrorOne('row-1', demo)).toBe('skipped');
    expect(sp.uploads).toHaveLength(0);
  });

  it('waits for the next try when SharePoint refuses the app, and says what the admin must grant', async () => {
    const sp = fakeSharepoint();
    sp.graph.upload.mockRejectedValueOnce(new GraphError('graph_upload_403', 403));
    const d = deps(sp, row(), project());
    expect(await mirrorOne('row-1', d)).toBe('retry');
    expect(d.retryLater).toHaveBeenCalledWith('row-1', 1, expect.stringContaining('Sites.Selected'));
  });

  it('reports failed after the last try', async () => {
    const sp = fakeSharepoint();
    sp.graph.upload.mockRejectedValueOnce(new GraphError('graph_upload_500', 500));
    const d = deps(sp, row({ attempts: 5 }), project(), { retryLater: vi.fn(async () => 'failed' as const) });
    expect(await mirrorOne('row-1', d)).toBe('failed');
  });

  it('does nothing when the mirror is off or the row is not due', async () => {
    const sp = fakeSharepoint();
    const off = deps(sp, row(), project(), { enabled: () => false });
    expect(await mirrorOne('row-1', off)).toBe('off');
    expect(off.claim).not.toHaveBeenCalled();
    const notDue = deps(sp, row(), project(), { claim: vi.fn(async () => null) });
    expect(await mirrorOne('row-1', notDue)).toBe('not_due');
  });

  it('keeps the clients folder list between files', async () => {
    const sp = fakeSharepoint();
    await mirrorOne('row-1', deps(sp, row(), project()));
    await mirrorOne('row-1', deps(sp, row({ fileName: 'b.pdf' }), project()));
    expect(sp.graph.siteDrives).toHaveBeenCalledTimes(1);
  });
});
