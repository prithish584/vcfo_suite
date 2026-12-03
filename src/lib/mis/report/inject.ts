import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { escapeXml } from './charts';

/**
 * MIS report — adds native chart parts to an .xlsx that exceljs wrote.
 *
 * For each sheet that gets charts this writes one drawing part (`xl/drawings/drawingN.xml`) with a
 * two-cell anchor and a graphic frame per chart, the drawing's relationships to its charts
 * (`xl/charts/chartN.xml`), a relationship from the sheet to the drawing, the `<drawing r:id>`
 * element in the sheet (in the place the schema wants it), and the content-type overrides for
 * every new part. It also keeps the line breaks of the sheets' input messages (`keepPromptBreaks`).
 * Everything else in the package is copied unchanged.
 */

/**
 * Where a chart sits: the cell its top-left corner is in and the cell its bottom-right corner is in,
 * 0-based, with an optional offset into that cell in EMUs (914400 to the inch).
 */
export type Anchor = { col: number; row: number; colOff?: number; rowOff?: number };

export type ChartPlacement = { sheet: string; xml: string; from: Anchor; to: Anchor; name?: string };

/** A PNG placed at a cell with its own size in pixels (the report's logos). It shares the sheet's drawing with the charts. */
export type ImagePlacement = { sheet: string; png: Uint8Array; from: Anchor; width: number; height: number; name?: string };

const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
export const CHART_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml';
export const DRAWING_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.drawing+xml';
const REL_DRAWING = `${NS_REL}/drawing`;
const REL_CHART = `${NS_REL}/chart`;
const REL_IMAGE = `${NS_REL}/image`;
/** EMU per pixel at 96 dpi. */
const EMU = 9525;

/** Worksheet elements that must come after `<drawing>` (ECMA-376 CT_Worksheet order). */
const AFTER_DRAWING = ['legacyDrawing', 'legacyDrawingHF', 'drawingHF', 'picture', 'oleObjects', 'controls', 'webPublishItems', 'tableParts', 'extLst'];

const unescapeXml = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name.replace(':', '\\:')}="([^"]*)"`).exec(tag);
  return m ? unescapeXml(m[1]) : null;
}

/** Sheet name → the sheet's part path, such as "xl/worksheets/sheet2.xml". */
export function sheetParts(files: Record<string, Uint8Array>): Map<string, string> {
  const workbook = strFromU8(files['xl/workbook.xml']);
  const rels = strFromU8(files['xl/_rels/workbook.xml.rels']);
  const targets = new Map<string, string>();
  for (const tag of rels.match(/<Relationship\b[^>]*>/g) ?? []) {
    const id = attr(tag, 'Id');
    const target = attr(tag, 'Target');
    if (id && target) targets.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  }
  const out = new Map<string, string>();
  for (const tag of workbook.match(/<sheet\b[^>]*>/g) ?? []) {
    const name = attr(tag, 'name');
    const rid = attr(tag, 'r:id');
    const part = rid ? targets.get(rid) : undefined;
    if (name !== null && part) out.set(name, part);
  }
  return out;
}

const relsPathOf = (part: string) => {
  const i = part.lastIndexOf('/');
  return `${part.slice(0, i)}/_rels/${part.slice(i + 1)}.rels`;
};

function nextIndex(files: Record<string, Uint8Array>, prefix: string): number {
  let top = 0;
  for (const k of Object.keys(files)) {
    const m = new RegExp(`^${prefix}(\\d+)\\.xml$`).exec(k);
    if (m) top = Math.max(top, Number(m[1]));
  }
  return top + 1;
}

/** Adds one relationship to a .rels part (created when missing) and returns its new id. */
function addRelationship(files: Record<string, Uint8Array>, relsPath: string, type: string, target: string): string {
  const existing = files[relsPath] ? strFromU8(files[relsPath]) : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${NS_PKG_REL}"></Relationships>`;
  const used = new Set((existing.match(/\sId="([^"]+)"/g) ?? []).map((m) => m.slice(5, -1)));
  let n = used.size + 1;
  while (used.has(`rId${n}`)) n += 1;
  const id = `rId${n}`;
  const rel = `<Relationship Id="${id}" Type="${type}" Target="${escapeXml(target)}"/>`;
  files[relsPath] = strToU8(existing.replace('</Relationships>', `${rel}</Relationships>`));
  return id;
}

/** Worksheet elements that come before `<drawing>` (ECMA-376 CT_Worksheet order). */
const BEFORE_DRAWING = [
  'sheetData',
  'sheetCalcPr',
  'sheetProtection',
  'protectedRanges',
  'scenarios',
  'autoFilter',
  'sortState',
  'dataConsolidate',
  'customSheetViews',
  'mergeCells',
  'phoneticPr',
  'conditionalFormatting',
  'dataValidations',
  'hyperlinks',
  'printOptions',
  'pageMargins',
  'pageSetup',
  'headerFooter',
  'rowBreaks',
  'colBreaks',
  'customProperties',
  'cellWatches',
  'ignoredErrors',
  'smartTags',
];

/** Where the last of the elements that precede `<drawing>` ends, so nested `extLst`s inside them are skipped. */
function endOfPrecedingElements(xml: string): number {
  let end = 0;
  for (const tag of BEFORE_DRAWING) {
    const close = xml.lastIndexOf(`</${tag}>`);
    if (close >= 0) end = Math.max(end, close + tag.length + 3);
    for (const m of xml.matchAll(new RegExp(`<${tag}\\b[^>]*/>`, 'g'))) end = Math.max(end, (m.index ?? 0) + m[0].length);
  }
  return end;
}

/**
 * Puts `<drawing r:id="…"/>` into a worksheet's XML where the schema expects it: after every element
 * that must precede it (data, merges, conditional formats, page set-up …) and before the sheet-level
 * `legacyDrawing`, `tableParts` or `extLst`. An `extLst` nested inside a conditional format (data bars
 * write one) is not the sheet's own and is skipped.
 */
export function insertDrawingElement(sheetXml: string, rid: string): string {
  if (/<drawing\b/.test(sheetXml)) throw new Error('The sheet already has a drawing.');
  let xml = sheetXml;
  if (!/<worksheet\b[^>]*\sxmlns:r=/.test(xml)) xml = xml.replace(/<worksheet\b/, `<worksheet xmlns:r="${NS_REL}"`);
  const el = `<drawing r:id="${rid}"/>`;
  const from = endOfPrecedingElements(xml);
  const rest = xml.slice(from);
  const after = new RegExp(`<(?:${AFTER_DRAWING.join('|')})[\\s>/]`).exec(rest);
  const at = after ? from + after.index : xml.lastIndexOf('</worksheet>');
  return xml.slice(0, at) + el + xml.slice(at);
}

function anchorXml(p: ChartPlacement, rid: string, id: number): string {
  const corner = (tag: string, a: Anchor) =>
    `<xdr:${tag}><xdr:col>${a.col}</xdr:col><xdr:colOff>${Math.round(a.colOff ?? 0)}</xdr:colOff><xdr:row>${a.row}</xdr:row><xdr:rowOff>${Math.round(a.rowOff ?? 0)}</xdr:rowOff></xdr:${tag}>`;
  return (
    `<xdr:twoCellAnchor editAs="oneCell">${corner('from', p.from)}${corner('to', p.to)}` +
    `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${id}" name="${escapeXml(p.name ?? `Chart ${id - 1}`)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>` +
    '<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>' +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="${NS_REL}" r:id="${rid}"/></a:graphicData></a:graphic>` +
    '</xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>'
  );
}

function pictureXml(p: ImagePlacement, rid: string, id: number): string {
  const a = p.from;
  return (
    `<xdr:oneCellAnchor><xdr:from><xdr:col>${a.col}</xdr:col><xdr:colOff>${Math.round(a.colOff ?? 0)}</xdr:colOff><xdr:row>${a.row}</xdr:row><xdr:rowOff>${Math.round(a.rowOff ?? 0)}</xdr:rowOff></xdr:from>` +
    `<xdr:ext cx="${Math.round(p.width * EMU)}" cy="${Math.round(p.height * EMU)}"/>` +
    `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${id}" name="${escapeXml(p.name ?? `Picture ${id}`)}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>` +
    `<xdr:blipFill><a:blip xmlns:r="${NS_REL}" r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
    '<xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>'
  );
}

function addOverrides(types: string, parts: Array<{ part: string; type: string }>): string {
  const add = parts.map((p) => `<Override PartName="/${p.part}" ContentType="${p.type}"/>`).join('');
  return types.replace('</Types>', `${add}</Types>`);
}

/**
 * Keeps the line breaks of every input message (a data validation's `prompt`) in a worksheet's XML.
 * exceljs writes a newline inside an attribute as it is, and an XML reader turns that into a space,
 * so the message's formula line (`workbook.ts`, `explain`) would run on after its sentence. Written
 * as `&#10;`, the break survives. Pure.
 */
export function keepPromptBreaks(sheetXml: string): string {
  if (!sheetXml.includes('prompt="')) return sheetXml;
  return sheetXml.replace(/(\sprompt=")([^"]*)(")/g, (_all, open: string, text: string, close: string) => `${open}${text.replace(/\r?\n/g, '&#10;')}${close}`);
}

/**
 * Returns the .xlsx with the charts (and any pictures) added, one drawing per sheet, and with the line
 * breaks of every input message kept (see `keepPromptBreaks`). A sheet name that is not in the
 * workbook throws. A workbook with no charts, no pictures and no input message with a line break is
 * returned as it came.
 */
export function addCharts(xlsx: Uint8Array, charts: ChartPlacement[], images: ImagePlacement[] = []): Uint8Array {
  const files: Record<string, Uint8Array> = unzipSync(xlsx);
  const sheetsXml = Object.keys(files).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k));
  let breaks = false;
  for (const k of sheetsXml) {
    const xml = strFromU8(files[k]);
    const kept = keepPromptBreaks(xml);
    if (kept !== xml) {
      files[k] = strToU8(kept);
      breaks = true;
    }
  }
  if (!charts.length && !images.length && !breaks) return xlsx;
  const parts = sheetParts(files);
  const overrides: Array<{ part: string; type: string }> = [];
  let chartN = nextIndex(files, 'xl/charts/chart');
  let drawingN = nextIndex(files, 'xl/drawings/drawing');

  let imageN = nextIndex(files, 'xl/media/image');
  const bySheet = new Map<string, ChartPlacement[]>();
  for (const c of charts) bySheet.set(c.sheet, [...(bySheet.get(c.sheet) ?? []), c]);
  for (const im of images) if (!bySheet.has(im.sheet)) bySheet.set(im.sheet, []);

  for (const [sheet, list] of bySheet) {
    const sheetPart = parts.get(sheet);
    if (!sheetPart || !files[sheetPart]) throw new Error(`No sheet named ${sheet}.`);
    const drawingPart = `xl/drawings/drawing${drawingN}.xml`;
    const drawingRels = relsPathOf(drawingPart);
    drawingN += 1;
    const anchors: string[] = [];
    list.forEach((c, i) => {
      const chartPart = `xl/charts/chart${chartN}.xml`;
      chartN += 1;
      files[chartPart] = strToU8(c.xml);
      overrides.push({ part: chartPart, type: CHART_CONTENT_TYPE });
      const rid = addRelationship(files, drawingRels, REL_CHART, `../charts/${chartPart.split('/').pop()}`);
      anchors.push(anchorXml(c, rid, i + 2));
    });
    images
      .filter((im) => im.sheet === sheet)
      .forEach((im, i) => {
        const media = `xl/media/image${imageN}.png`;
        imageN += 1;
        files[media] = im.png;
        const rid = addRelationship(files, drawingRels, REL_IMAGE, `../media/${media.split('/').pop()}`);
        anchors.push(pictureXml(im, rid, list.length + i + 2));
      });
    files[drawingPart] = strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${anchors.join('')}</xdr:wsDr>`,
    );
    overrides.push({ part: drawingPart, type: DRAWING_CONTENT_TYPE });
    const sheetRid = addRelationship(files, relsPathOf(sheetPart), REL_DRAWING, `../drawings/${drawingPart.split('/').pop()}`);
    files[sheetPart] = strToU8(insertDrawingElement(strFromU8(files[sheetPart]), sheetRid));
  }

  if (overrides.length || images.length) {
    let types = addOverrides(strFromU8(files['[Content_Types].xml']), overrides);
    if (images.length && !/Extension="png"/i.test(types)) types = types.replace('</Types>', '<Default Extension="png" ContentType="image/png"/></Types>');
    files['[Content_Types].xml'] = strToU8(types);
  }

  // exceljs writes folder entries ("xl/"); a package needs only the parts.
  const out: Zippable = {};
  for (const [name, data] of Object.entries(files)) if (!name.endsWith('/')) out[name] = data;
  return zipSync(out, { level: 6 });
}
