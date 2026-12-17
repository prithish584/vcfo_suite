import ExcelJS from 'exceljs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

type WorkbookInput = Parameters<ExcelJS.Workbook['xlsx']['load']>[0];

const COMMENTS_REL = /<Relationship\b[^>]*relationships\/comments"[^>]*\/>/g;

/**
 * The same workbook with its cell notes unlinked. ExcelJS cannot load notes whose link has an
 * absolute target ("/xl/comments/comment1.xml"), which openpyxl and some other tools write. The
 * importers read cell values, not notes, so the notes are dropped and the load is tried again.
 */
export function withoutCellNotes(input: Uint8Array): Uint8Array | null {
  try {
    const files = unzipSync(input);
    let changed = false;
    for (const name of Object.keys(files)) {
      if (!/^xl\/worksheets\/_rels\/[^/]+\.rels$/.test(name)) continue;
      const xml = strFromU8(files[name]);
      const next = xml.replace(COMMENTS_REL, '');
      if (next !== xml) {
        files[name] = strToU8(next);
        changed = true;
      }
    }
    return changed ? zipSync(files) : null;
  } catch {
    return null;
  }
}

/** Loads a workbook, retrying once without cell notes. Null when it is not a workbook. */
export async function loadWorkbook(input: ArrayBuffer | Uint8Array): Promise<ExcelJS.Workbook | null> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const first = new ExcelJS.Workbook();
  try {
    await first.xlsx.load(bytes as unknown as WorkbookInput);
    return first;
  } catch {
    const retry = withoutCellNotes(bytes);
    if (!retry) return null;
    const second = new ExcelJS.Workbook();
    try {
      await second.xlsx.load(retry as unknown as WorkbookInput);
      return second;
    } catch {
      return null;
    }
  }
}
