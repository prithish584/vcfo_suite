import type { MinutesDoc } from './minutes';
import { boardPaperDocx, TEXT_WIDTH, type Block, type LetterheadFile } from './notice-docx';

/**
 * The minutes draft as a Word file, on the client's letterhead when one is uploaded (the same
 * rules as the notice and agenda). Times New Roman 12 pt, the title in bold, the meeting block
 * as two columns, the directors present and on leave as numbered lists, then each agenda item
 * with its record and resolution, the closing line and the chairperson's signature block.
 */
export function minutesDocxBlocks(doc: MinutesDoc): Block[] {
  const out: Block[] = [];
  out.push({ text: doc.title, bold: true, center: true, after: 360 });
  out.push({ table: doc.meta, labelWidth: 2268, width: TEXT_WIDTH, indent: 0 });
  out.push({ text: '', after: 120 });
  const list = (heading: string, lines: string[]) => {
    out.push({ text: heading, bold: true, underline: true, after: 120 });
    if (!lines.length) out.push({ text: 'None', indent: 567, after: 160 });
    lines.forEach((l, i) => out.push({ runs: [{ text: `${i + 1}.` }, { text: l, tabBefore: true }], indent: 1134, hanging: 567, after: 80 }));
    out.push({ text: '', after: 120 });
  };
  list('PRESENT:', doc.present.map((p) => p.line));
  list('LEAVE OF ABSENCE:', doc.absent.map((p) => p.line));
  for (const it of doc.items) {
    out.push({ runs: [{ text: `${it.n}.`, bold: true }, { text: it.heading, bold: true, tabBefore: true }], indent: 567, hanging: 567, justify: true, after: 120 });
    for (const s of it.subs) out.push({ runs: [{ text: s.n }, { text: s.text, tabBefore: true }], indent: 1247, hanging: 680, justify: true, after: 80 });
    for (const r of it.record) out.push({ text: r, indent: 567, justify: true, after: 120 });
    for (const r of it.resolution) out.push({ text: r, indent: 567, justify: true, after: 120 });
    out.push({ text: '', after: 80 });
  }
  out.push({ text: doc.closing, justify: true, after: 600 });
  const [role, ...rest] = doc.signature;
  out.push({ text: '______________________________', after: 40 });
  out.push({ text: role ?? 'Chairperson', bold: true, after: 40 });
  rest.forEach((s) => out.push({ text: s, after: 40 }));
  return out;
}

export function minutesDocx(doc: MinutesDoc, footerLines: string[], letterhead?: LetterheadFile | null): Buffer {
  return boardPaperDocx(minutesDocxBlocks(doc), footerLines, letterhead);
}
