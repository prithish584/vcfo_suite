// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { MisSnapshot } from '../model';
import { dashboardBottom, pdfFirstPagePng } from './page-image';
import { misReportPdf } from './pdf';

/** The dashboard picture of the monthly email: page 1 of the PDF as a PNG, or null when it cannot be drawn. */

const snapshot = {
  orgName: 'Acme Advisory',
  month: '2026-11',
  periodText: null,
  currency: 'INR',
  serviceLines: [],
  statement: {
    revenue: 4526384.37,
    direct: 1300000,
    directOverheads: 0,
    corporateOverheads: 600000,
    unallocatedOverheads: 0,
    ebitda: 2626384.37,
    ebitdaPct: 0.58,
    otherIncome: 40000,
    depreciation: 40000,
    interest: 20000,
    pbt: 2606384.37,
    tax: 650000,
    pat: 1956384.37,
    cashClosing: 19000000,
    heads: [],
    unmapped: [],
    lines: [{ serviceLineId: 'adv', code: 'ADV', name: 'Advisory', revenue: 4526384.37, direct: 1300000, directOverheads: 0, allocatedOverheads: 600000, ebitda: 2626384.37, ebitdaPct: 0.58 }],
  },
  kpis: { revenue: 4526384.37, ebitda: 2626384.37, ebitdaPct: 0.58, pat: 1956384.37, cashClosing: 19000000, previous: null },
  salary: null,
  checks: [],
  notes: [],
} as unknown as MisSnapshot;

const canvasLoads = await import('@napi-rs/canvas').then(
  () => true,
  () => false,
);

describe('pdfFirstPagePng', () => {
  it('draws page 1 of the MIS PDF as a PNG, cut where the dashboard ends', async () => {
    const pdf = await misReportPdf(snapshot, { versionSeq: 1 });
    const png = await pdfFirstPagePng(pdf, 700);
    // Where the native canvas cannot load, the soft failure is the contract: null, never a throw.
    if (!canvasLoads) return expect(png).toBeNull();
    expect(png).not.toBeNull();
    expect([...png!.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    // IHDR: the width asked for, and a height shorter than the whole A4 landscape page (700 × 210 / 297 = 495).
    expect(png!.readUInt32BE(16)).toBe(700);
    expect(png!.readUInt32BE(20)).toBeGreaterThan(200);
    expect(png!.readUInt32BE(20)).toBeLessThan(495);
    // The PDF is still whole for the attachment: PDF.js was given a copy.
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe('%PDF-');
  }, 30_000);

  it('answers null for bytes that are not a PDF', async () => {
    expect(await pdfFirstPagePng(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });
});

describe('dashboardBottom', () => {
  const page = (height: number, inked: Array<[number, number]>) => {
    const width = 10;
    const rgba = new Uint8Array(width * height * 4).fill(240);
    for (const [from, to] of inked) for (let y = from; y < to; y += 1) rgba.fill(20, y * width * 4, y * width * 4 + 8);
    return dashboardBottom(rgba, width, height);
  };

  it('cuts at the start of the lowest tall empty band, leaving the page footer out', () => {
    expect(
      page(100, [
        [5, 60],
        [95, 97],
      ]),
    ).toBe(60);
  });

  it('keeps a full page whole', () => {
    expect(page(100, [[5, 97]])).toBeNull();
    expect(page(100, [])).toBeNull();
  });
});
