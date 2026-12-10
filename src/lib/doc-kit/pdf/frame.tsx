import type { ReactNode } from 'react';
import { Document, Image, Line, Page, Rect, StyleSheet, Svg, Text, View } from '@react-pdf/renderer';
import { COLOR, FONT_FAMILY, PREPARED_WITH, TYPE } from '../tokens';
import type { DocMeta } from '../types';
import { logoSrc, registerFonts } from './fonts';

/** Page margins in points. The top and bottom leave room for the running header and the footer. */
const MARGIN = { portrait: { x: 30, top: 34, bottom: 36 }, landscape: { x: 24, top: 30, bottom: 32 } } as const;

const s = StyleSheet.create({
  running: { position: 'absolute', top: 14, left: 0, right: 0, fontSize: 6.5, color: COLOR.muted },
  footer: { position: 'absolute', bottom: 12, flexDirection: 'row', justifyContent: 'space-between', fontSize: TYPE.footer, color: COLOR.muted },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  logos: { flexDirection: 'row', alignItems: 'center' },
  divider: { width: 0.8, height: 26, backgroundColor: COLOR.line, marginHorizontal: 9 },
  titleBox: { marginLeft: 14, flexShrink: 1 },
  title: { fontSize: TYPE.title, fontWeight: 700, color: COLOR.navy },
  client: { fontSize: TYPE.subtitle, fontWeight: 500, color: COLOR.navyMid, marginTop: 1 },
  subtitle: { fontSize: 8, color: COLOR.muted, marginTop: 1 },
  period: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', borderLeft: `1pt solid ${COLOR.orange}`, paddingLeft: 10 },
  calIcon: { width: 24, height: 24, borderRadius: 4, backgroundColor: COLOR.orange, alignItems: 'center', justifyContent: 'center', marginRight: 7 },
  periodLabel: { fontSize: 12, fontWeight: 700, color: COLOR.navy },
  periodLine: { fontSize: 6.8, color: COLOR.ink, marginTop: 1 },
});

export type DocFrameProps = {
  /** The PDF's title property, and the running header on pages 2 onwards. */
  title: string;
  orientation?: 'portrait' | 'landscape';
  /** The full header, drawn once at the top of page 1 (a `DocHeader`). */
  header?: ReactNode;
  /** The small line at the top of every later page. Default: the title. */
  runningTitle?: string;
  children: ReactNode;
};

/**
 * The page of every SBC document: A4, pale blue background, Roboto, a header on page 1, a small
 * running header on later pages, and a footer on every page ("Prepared with VCFO Suite by SBC",
 * "Page X of Y"). Returns the whole `<Document>`, ready for `renderDocPdf`.
 */
export function DocFrame({ title, orientation = 'portrait', header, runningTitle, children }: DocFrameProps) {
  registerFonts();
  const m = MARGIN[orientation];
  const edge = { left: m.x, right: m.x };
  return (
    <Document title={title} author="SBC · VCFO Suite" creator="VCFO Suite" producer="VCFO Suite">
      <Page
        size="A4"
        orientation={orientation}
        style={{ paddingTop: m.top, paddingBottom: m.bottom, paddingHorizontal: m.x, fontFamily: FONT_FAMILY, fontSize: TYPE.body, color: COLOR.ink, backgroundColor: COLOR.page }}
      >
        <Text fixed style={[s.running, edge]} render={({ pageNumber }) => (pageNumber > 1 ? (runningTitle ?? title) : '')} />
        {header}
        {children}
        <View fixed style={[s.footer, edge]}>
          <Text>{PREPARED_WITH}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

/** A small orange rounded calendar icon, white strokes. */
function CalendarIcon() {
  return (
    <View style={s.calIcon}>
      <Svg width={12} height={12} viewBox="0 0 12 12">
        <Rect x={0.5} y={1.5} width={11} height={10} rx={1.5} fill="none" stroke={COLOR.white} strokeWidth={1.1} />
        <Line x1={0.5} x2={11.5} y1={4.5} y2={4.5} stroke={COLOR.white} strokeWidth={1.1} />
        <Rect x={3} y={6.5} width={2} height={2} fill={COLOR.white} />
        <Rect x={7} y={6.5} width={2} height={2} fill={COLOR.white} />
      </Svg>
    </View>
  );
}

/**
 * The header of page 1: the SBC and VCFO Suite logos, a divider, the title with the client under
 * it, and (when given) the period block on the right with its orange rule and calendar icon.
 */
export function DocHeader({ title, client, subtitle, period }: DocMeta) {
  const sbc = logoSrc('sbc');
  const vcfo = logoSrc('vcfo');
  return (
    <View style={s.head}>
      <View style={s.logos}>
        {sbc ? <Image src={sbc} style={{ height: 26 }} /> : null}
        {sbc && vcfo ? <View style={s.divider} /> : null}
        {vcfo ? <Image src={vcfo} style={{ height: 30 }} /> : null}
      </View>
      <View style={s.titleBox}>
        <Text style={s.title}>{title}</Text>
        {client ? <Text style={s.client}>{client}</Text> : null}
        {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
      </View>
      {period ? (
        <View style={s.period}>
          <CalendarIcon />
          <View>
            <Text style={s.periodLabel}>{period.label}</Text>
            {(period.lines ?? []).map((l) => (
              <Text key={l} style={s.periodLine}>
                {l}
              </Text>
            ))}
            {period.version ? <Text style={s.periodLine}>{`Version v${String(period.version).replace(/^v/i, '')}`}</Text> : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}
