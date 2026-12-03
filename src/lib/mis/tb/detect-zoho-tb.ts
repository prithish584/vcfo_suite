import ExcelJS from 'exceljs';

/**
 * MIS — tells a Zoho Books trial balance apart from other files. Since 3 Dec 2026 such a file is read
 * by `parse-zoho-tb.ts`; this check only names the file when that reader could not read it, so the
 * message says what to export instead of a general "not an accounts file".
 *
 * Zoho Books' Trial Balance report heads its columns "Account" with "Net Debit" and "Net Credit"
 * (or "Debit" and "Credit" under a "Trial Balance" title and an "Account Code" column), where
 * Tally's export has "Particulars" and "Closing Balance". Only the first rows are looked at.
 */
export async function looksLikeZohoTrialBalance(input: Uint8Array): Promise<boolean> {
  const rows: string[][] = [];
  const text = new TextDecoder().decode(input.subarray(0, 4000));
  if (!text.startsWith('PK')) {
    // A CSV export: the header is in the first lines.
    rows.push(...text.split(/\r?\n/).slice(0, 15).map((l) => l.split(',').map((c) => c.replace(/^"|"$/g, '').trim().toLowerCase())));
  } else {
    try {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(Buffer.from(input) as unknown as ArrayBuffer);
      const ws = wb.worksheets[0];
      if (!ws) return false;
      for (let r = 1; r <= Math.min(ws.rowCount, 15); r++) {
        const row: string[] = [];
        ws.getRow(r).eachCell({ includeEmpty: false }, (c) => row.push(String(c.text ?? '').trim().toLowerCase()));
        rows.push(row);
      }
    } catch {
      return false;
    }
  }
  const cells = rows.flat();
  const has = (re: RegExp) => cells.some((c) => re.test(c));
  if (has(/^particulars$/) || has(/closing balance/)) return false;
  return has(/^account( name)?$/) && ((has(/^net debit$/) && has(/^net credit$/)) || (has(/^account code$/) && has(/^debit$/) && has(/^credit$/)));
}
