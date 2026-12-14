import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * The payroll copies of a SharePoint evidence run: the documents vault (for staff only) and the
 * labour registers' paysheet, with the state from the folder names, the client's latest registers
 * or the registered office. The repositories and storage are mocked; the bytes are made up.
 */

vi.mock('@/db/repositories/documents', () => ({ createDocument: vi.fn(async () => ({ id: 'doc-1' })) }));
vi.mock('@/db/repositories/engagements/read', () => ({
  getEngagementById: vi.fn(async () => null),
  checklistStateFromRow: vi.fn(() => ({})),
}));
vi.mock('@/db/repositories/labour-registers', () => ({ listBatches: vi.fn(), listUploads: vi.fn(), openBatch: vi.fn() }));
vi.mock('@/lib/labour-registers/ingest-upload', () => {
  class RegisterUploadRefused extends Error {
    constructor(
      message: string,
      readonly status: number,
    ) {
      super(message);
    }
  }
  return { RegisterUploadRefused, ingestRegisterUpload: vi.fn() };
});
vi.mock('@/storage/s3', () => ({ putObject: vi.fn(), bucketKey: (bucket: string, path: string) => `${bucket}/${path}` }));

const { createDocument } = await import('@/db/repositories/documents');
const { getEngagementById, checklistStateFromRow } = await import('@/db/repositories/engagements/read');
const labour = await import('@/db/repositories/labour-registers');
const ingest = await import('@/lib/labour-registers/ingest-upload');
const { putObject } = await import('@/storage/s3');
const { LabourBatchRefused } = await import('@/lib/labour-registers/stage-gate');
const { applyEvidenceRoutes } = await import('./routes');
type EvidenceRouteFile = import('./routes').EvidenceRouteFile;

const manager: AuthContext = { userId: '33333333-3333-4333-8333-333333333333', email: 'm@x.test', name: 'Manager', role: 'manager' };
const ENG = '11111111-1111-4111-8111-111111111111';
const BYTES = new Uint8Array([1, 2, 3]);
const io = (download = vi.fn(async () => BYTES)) => ({ engagementDbId: ENG, download });
const batch = (over: Record<string, unknown> = {}) => ({ id: 'batch-1', engagementId: ENG, stateCode: 'TG', markedReadyAt: null, ...over });
const statusError = (status: number) => Object.assign(new Error(`graph ${status}`), { status });

const paysheet = (over: Partial<EvidenceRouteFile> = {}): EvidenceRouteFile => ({
  name: 'Paysheet April.xlsx',
  path: 'Payroll/Telangana/5. FY 2026-27/1.April/Paysheet April.xlsx',
  itemId: 'item-1',
  size: 3,
  routes: [{ to: 'registers', month: '2026-04' }],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(labour.listBatches).mockResolvedValue([]);
  vi.mocked(labour.listUploads).mockResolvedValue([]);
  vi.mocked(labour.openBatch).mockResolvedValue(batch() as never);
  vi.mocked(ingest.ingestRegisterUpload).mockResolvedValue({} as never);
});

describe('the documents vault', () => {
  it('files the copy for staff only, under its folder, keyed by the file hash', async () => {
    const result = await applyEvidenceRoutes(manager, { name: 'GMC policy.pdf', path: 'Insurance/GMC policy.pdf', itemId: 'i', size: 3, routes: [{ to: 'vault', category: 'Insurance' }] }, io());
    expect(result).toEqual({ outcome: 'to_vault', message: 'Filed in the documents vault under Insurance, for staff only.' });
    const key = vi.mocked(putObject).mock.calls[0]![0];
    expect(key).toMatch(new RegExp(`^engagement-documents/${ENG}/vault/sharepoint-[0-9a-f]{16}-GMC policy\\.pdf$`));
    expect(createDocument).toHaveBeenCalledWith(manager, expect.objectContaining({ engagementId: ENG, objectKey: key, category: 'Insurance', sharedWithClient: false }));
  });

  it('gives the same key to the same bytes, so a second run does not file it twice', async () => {
    const file = { name: 'NPS.pdf', path: 'NPS/NPS.pdf', itemId: 'i', size: 3, routes: [{ to: 'vault' as const, category: 'NPS' }] };
    await applyEvidenceRoutes(manager, file, io());
    await applyEvidenceRoutes(manager, file, io());
    const [first, second] = vi.mocked(putObject).mock.calls.map((c) => c[0]);
    expect(first).toBe(second);
  });
});

describe('the labour registers', () => {
  it('files an Excel paysheet as the month\'s paysheet, with the state from the folder name', async () => {
    const result = await applyEvidenceRoutes(manager, paysheet(), io());
    expect(labour.openBatch).toHaveBeenCalledWith(manager, { engagementId: ENG, stateCode: 'TG', periodFrom: '2026-04-01', periodTo: '2026-04-30' });
    expect(ingest.ingestRegisterUpload).toHaveBeenCalledWith(manager, expect.objectContaining({ slot: 'paysheet', fileName: 'Paysheet April.xlsx', bytes: BYTES }));
    expect(result.outcome).toBe('to_registers');
    expect(result.message).toBe('Filed as the paysheet of April 2026 for Telangana in the labour registers (state from the folder name).');
  });

  it('takes the client\'s latest registers when the names give no state, then the registered office', async () => {
    const plain = paysheet({ path: 'Payroll/5. FY 2026-27/1.April/Paysheet April.xlsx' });
    vi.mocked(labour.listBatches).mockResolvedValueOnce([batch({ stateCode: 'KA' })] as never);
    expect((await applyEvidenceRoutes(manager, plain, io())).message).toMatch(/for Karnataka .*latest registers/);

    vi.mocked(getEngagementById).mockResolvedValueOnce({ id: ENG } as never);
    vi.mocked(checklistStateFromRow).mockReturnValueOnce({ 'pre-6': { responses: { registeredOfficeState: 'Maharashtra' } } } as never);
    const office = await applyEvidenceRoutes(manager, plain, io());
    expect(office.outcome).toBe('to_registers');
    expect(office.message).toMatch(/for Maharashtra .*registered office/);
    expect(labour.openBatch).toHaveBeenLastCalledWith(manager, expect.objectContaining({ stateCode: 'MH' }));
  });

  it('holds a paysheet when no state can be found', async () => {
    const result = await applyEvidenceRoutes(manager, paysheet({ path: 'Payroll/5. FY 2026-27/1.April/Paysheet April.xlsx' }), io());
    expect(result.outcome).toBe('held');
    expect(result.message).toMatch(/no state was found/);
    expect(labour.openBatch).not.toHaveBeenCalled();
  });

  it('holds a paysheet whose folder names a state the client keeps no registers for', async () => {
    vi.mocked(labour.listBatches).mockResolvedValueOnce([batch({ stateCode: 'KA' })] as never);
    const result = await applyEvidenceRoutes(manager, paysheet(), io());
    expect(result.outcome).toBe('held');
    expect(result.message).toMatch(/points to Telangana, but this client's labour registers are for Karnataka/);
    expect(labour.openBatch).not.toHaveBeenCalled();
  });

  it('never files over another paysheet, and says when the same file is already there', async () => {
    vi.mocked(labour.listUploads).mockResolvedValueOnce([{ slot: 'paysheet', fileName: 'Paysheet (hand).xlsx', sha256: 'other' }] as never);
    const held = await applyEvidenceRoutes(manager, paysheet(), io());
    expect(held.outcome).toBe('held');
    expect(held.message).toMatch(/already has a paysheet \(Paysheet \(hand\)\.xlsx\)/);
    expect(ingest.ingestRegisterUpload).not.toHaveBeenCalled();

    const { createHash } = await import('node:crypto');
    const same = createHash('sha256').update(BYTES).digest('hex');
    vi.mocked(labour.listUploads).mockResolvedValueOnce([{ slot: 'paysheet', fileName: 'Paysheet April.xlsx', sha256: same }] as never);
    expect(await applyEvidenceRoutes(manager, paysheet(), io())).toMatchObject({ outcome: 'to_registers', message: 'Already the paysheet of April 2026 for Telangana.' });
  });

  it('holds a paysheet for a closed period, before incorporation, or that cannot be read', async () => {
    vi.mocked(labour.openBatch).mockResolvedValueOnce(batch({ markedReadyAt: new Date() }) as never);
    expect((await applyEvidenceRoutes(manager, paysheet(), io())).message).toMatch(/are closed/);

    vi.mocked(labour.openBatch).mockRejectedValueOnce(new LabourBatchRefused('Not incorporated yet.', 409, 'not_incorporated'));
    expect(await applyEvidenceRoutes(manager, paysheet(), io())).toEqual({ outcome: 'held', message: 'Held: Not incorporated yet.' });

    vi.mocked(ingest.ingestRegisterUpload).mockRejectedValueOnce(new ingest.RegisterUploadRefused('No column headings were found in that sheet.', 400));
    expect(await applyEvidenceRoutes(manager, paysheet(), io())).toEqual({ outcome: 'held', message: 'Held: No column headings were found in that sheet.' });
  });
});

describe('downloads', () => {
  it('lists a file gone from SharePoint as an error and one over 15 MB as too large, and stops on any other failure', async () => {
    expect((await applyEvidenceRoutes(manager, paysheet(), io(vi.fn(async () => Promise.reject(statusError(404)))))).outcome).toBe('error');
    expect((await applyEvidenceRoutes(manager, paysheet(), io(vi.fn(async () => Promise.reject(statusError(413)))))).outcome).toBe('too_large');
    expect((await applyEvidenceRoutes(manager, paysheet({ size: 16 * 1024 * 1024 }), io())).outcome).toBe('too_large');
    await expect(applyEvidenceRoutes(manager, paysheet(), io(vi.fn(async () => Promise.reject(statusError(401)))))).rejects.toThrow('graph 401');
  });
});
