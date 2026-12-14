import PizZip from 'pizzip';
import { getItem } from '@/data/checklist';
import { extractItemResponses } from '@/lib/checklist/checklist-responses';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';

/**
 * THE CLIENT'S LETTERHEAD on board meeting papers (owner, 14 Dec 2026). The intern uploads the
 * company's letterhead in the Company letterhead step (`post-9`, field `letterheadFile`), and
 * the first board meeting's notice and agenda are printed on it instead of the plain name line
 * VCFO Suite draws when there is none.
 *
 * Two kinds of upload work:
 * - a Word file (.docx): its page header (and its page footer, when it has one) is copied into
 *   the notice, with the pictures they use;
 * - a picture of the header (.png or .jpg): it goes across the top of every page, at the width
 *   of the text column.
 *
 * This file is pure (bytes in, Word parts out); the repository fetches the upload from storage.
 */

export const LETTERHEAD_STEP_ID = 'post-9';
export const LETTERHEAD_FIELD_ID = 'letterheadFile';

type State = Record<string, ChecklistItemStateSlice | undefined> | null | undefined;

/** The storage path of the uploaded letterhead, or null when none is uploaded. */
export function letterheadPathFromState(state: State): string | null {
  const item = getItem(LETTERHEAD_STEP_ID);
  if (!item || !state) return null;
  const path = (extractItemResponses(item, state[LETTERHEAD_STEP_ID])[LETTERHEAD_FIELD_ID] ?? '').trim();
  return path && !/^https?:/i.test(path) ? path : null;
}

export type LetterheadKind = 'docx' | 'png' | 'jpeg';

export function letterheadKindOf(path: string): LetterheadKind | null {
  const ext = path.toLowerCase().split('?')[0]!.split('.').pop();
  if (ext === 'docx') return 'docx';
  if (ext === 'png') return 'png';
  if (ext === 'jpg' || ext === 'jpeg') return 'jpeg';
  return null;
}

/** A Word part (header or footer) ready to drop into a generated file. */
export interface RawPart {
  /** The whole part XML (`<w:hdr>` or `<w:ftr>`). */
  xml: string;
  /** The part's own relationships file, when it uses pictures or links. */
  rels?: string;
  /** Files the relationships point at, by their path inside `word/`. */
  files: Array<{ path: string; data: Uint8Array }>;
}

export interface LetterheadParts {
  header: RawPart;
  footer?: RawPart;
}

/** Width and height in pixels of a PNG or JPEG, or null when the bytes are not one. */
export function imageSize(data: Uint8Array, kind: 'png' | 'jpeg'): { width: number; height: number } | null {
  if (kind === 'png') {
    if (data.length < 24 || data[0] !== 0x89 || data[1] !== 0x50) return null;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (data[0] !== 0xff || data[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < data.length) {
    if (data[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = data[i + 1]!;
    const len = (data[i + 2]! << 8) + data[i + 3]!;
    // Start-of-frame markers carry the size (not DHT c4, JPG c8 or DAC cc).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (data[i + 5]! << 8) + data[i + 6]!, width: (data[i + 7]! << 8) + data[i + 8]! };
    }
    i += 2 + len;
  }
  return null;
}

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

/** One twip is 635 EMU (the unit Word uses for picture sizes). */
const EMU_PER_TWIP = 635;
/** The picture never takes more than 4 cm of height. */
const MAX_HEIGHT_TWIPS = 2268;

/** A header that is just the picture, at the text width (smaller if it would be over 4 cm tall). */
export function imageLetterhead(data: Uint8Array, kind: 'png' | 'jpeg', textWidthTwips: number): LetterheadParts | null {
  const size = imageSize(data, kind);
  if (!size || size.width <= 0 || size.height <= 0) return null;
  let width = textWidthTwips;
  let height = Math.round((width * size.height) / size.width);
  if (height > MAX_HEIGHT_TWIPS) {
    width = Math.round((width * MAX_HEIGHT_TWIPS) / height);
    height = MAX_HEIGHT_TWIPS;
  }
  const cx = width * EMU_PER_TWIP;
  const cy = height * EMU_PER_TWIP;
  const file = `media/letterhead.${kind === 'png' ? 'png' : 'jpeg'}`;
  const drawing = `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Letterhead"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="Letterhead"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLetterhead"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
  return {
    header: {
      xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${W_NS}><w:p><w:pPr><w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr><w:r>${drawing}</w:r></w:p></w:hdr>`,
      rels: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdLetterhead" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${file}"/></Relationships>`,
      files: [{ path: file, data }],
    },
  };
}

function relTargets(rels: string): Array<{ id: string; target: string; external: boolean }> {
  const out: Array<{ id: string; target: string; external: boolean }> = [];
  for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const attrs = m[1]!;
    const id = /\bId="([^"]+)"/.exec(attrs)?.[1];
    const target = /\bTarget="([^"]+)"/.exec(attrs)?.[1];
    if (id && target) out.push({ id, target, external: /TargetMode="External"/.test(attrs) });
  }
  return out;
}

/** The part a section points at: the default one, else the first-page one, else any. */
function partFor(documentXml: string, kind: 'header' | 'footer'): string | null {
  const refs = [...documentXml.matchAll(new RegExp(`<w:${kind}Reference\\b([^>]*)/>`, 'g'))].map((m) => ({
    type: /w:type="([^"]+)"/.exec(m[1]!)?.[1] ?? 'default',
    id: /r:id="([^"]+)"/.exec(m[1]!)?.[1] ?? '',
  }));
  const pick = refs.find((r) => r.type === 'default') ?? refs.find((r) => r.type === 'first') ?? refs[0];
  return pick?.id || null;
}

function copyPart(zip: PizZip, docRels: string, documentXml: string, kind: 'header' | 'footer'): RawPart | null {
  const id = partFor(documentXml, kind);
  if (!id) return null;
  const target = relTargets(docRels).find((r) => r.id === id)?.target;
  if (!target) return null;
  const path = target.replace(/^\/?word\//, '').replace(/^\//, '');
  const xml = zip.file(`word/${path}`)?.asText();
  if (!xml) return null;
  const name = path.split('/').pop()!;
  const rels = zip.file(`word/_rels/${name}.rels`)?.asText();
  const files: RawPart['files'] = [];
  if (rels) {
    for (const r of relTargets(rels)) {
      if (r.external) continue;
      const inner = r.target.replace(/^\/?word\//, '').replace(/^\//, '');
      const data = zip.file(`word/${inner}`)?.asUint8Array();
      if (data) files.push({ path: inner, data });
    }
  }
  // A header that holds nothing to show (no text, no picture, no shape) is not a letterhead.
  const shows = /<w:t[ >]|<w:drawing>|<w:pict>|<v:shape\b|<mc:AlternateContent>/.test(xml);
  if (!shows) return null;
  return { xml, ...(rels ? { rels } : {}), files };
}

/** The page header (and footer, if any) of an uploaded Word letterhead, or null when it has none. */
export function docxLetterhead(data: Uint8Array): LetterheadParts | null {
  let zip: PizZip;
  try {
    zip = new PizZip(data);
  } catch {
    return null;
  }
  const documentXml = zip.file('word/document.xml')?.asText();
  const docRels = zip.file('word/_rels/document.xml.rels')?.asText();
  if (!documentXml || !docRels) return null;
  const header = copyPart(zip, docRels, documentXml, 'header');
  if (!header) return null;
  const footer = copyPart(zip, docRels, documentXml, 'footer');
  return { header, ...(footer ? { footer } : {}) };
}

/** The Word parts for an uploaded letterhead, or null when it cannot be used. */
export function letterheadParts(data: Uint8Array, kind: LetterheadKind, textWidthTwips: number): LetterheadParts | null {
  return kind === 'docx' ? docxLetterhead(data) : imageLetterhead(data, kind, textWidthTwips);
}
