import { StyleSheet, Text, View } from '@react-pdf/renderer';
import { toTableRows } from '../../rows';
import { COLOR } from '../../tokens';
import type { DocCells, DocColumn, DocMeta, KeyValueItem } from '../../types';
import { DocFrame, DocHeader } from '../frame';
import { Callout, KeyValue } from '../parts';
import { DataTable } from '../table';

/** One block of a brief, drawn in order. */
export type BriefBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'bullets'; items: readonly string[] }
  | { type: 'table'; title?: string; columns: readonly DocColumn[]; rows: readonly DocCells[]; totals?: DocCells }
  | { type: 'keyValue'; title?: string; items: readonly KeyValueItem[] }
  | { type: 'callout'; label: string; value: string };

export type BriefDocProps = { meta: DocMeta; blocks: readonly BriefBlock[] };

const s = StyleSheet.create({
  heading: { fontSize: 11, fontWeight: 700, color: COLOR.navy, marginTop: 6, marginBottom: 4, borderLeft: `3pt solid ${COLOR.orange}`, paddingLeft: 6 },
  para: { fontSize: 9, lineHeight: 1.45, color: COLOR.ink, marginBottom: 6 },
  bullet: { flexDirection: 'row', marginBottom: 3 },
  dot: { width: 10, fontSize: 9, color: COLOR.orange, fontWeight: 700 },
  bulletText: { flex: 1, fontSize: 9, lineHeight: 1.4, color: COLOR.ink },
  tableTitle: { fontSize: 9, fontWeight: 700, color: COLOR.navy, marginBottom: 3 },
});

function Block({ block }: { block: BriefBlock }) {
  switch (block.type) {
    case 'heading':
      return <Text style={s.heading} wrap={false} minPresenceAhead={50}>{block.text}</Text>;
    case 'paragraph':
      return <Text style={s.para}>{block.text}</Text>;
    case 'bullets':
      return (
        <View style={{ marginBottom: 6 }}>
          {block.items.map((t, i) => (
            <View key={i} style={s.bullet} wrap={false}>
              <Text style={s.dot}>•</Text>
              <Text style={s.bulletText}>{t}</Text>
            </View>
          ))}
        </View>
      );
    case 'table':
      return (
        <>
          {block.title ? <Text style={s.tableTitle} wrap={false} minPresenceAhead={60}>{block.title}</Text> : null}
          <DataTable columns={block.columns} rows={toTableRows(block.columns, block)} />
        </>
      );
    case 'keyValue':
      return <KeyValue title={block.title} items={block.items} />;
    case 'callout':
      return <Callout label={block.label} value={block.value} />;
  }
}

/** A brief: header, then headings, paragraphs, bullets, small tables, key-value boxes and call-outs in the order given. A4 portrait. */
export function BriefDoc({ meta, blocks }: BriefDocProps) {
  return (
    <DocFrame title={meta.title} header={<DocHeader {...meta} />} runningTitle={[meta.title, meta.client].filter(Boolean).join(' · ')}>
      {blocks.map((b, i) => (
        <Block key={i} block={b} />
      ))}
    </DocFrame>
  );
}
