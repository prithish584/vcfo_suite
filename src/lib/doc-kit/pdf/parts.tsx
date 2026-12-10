import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from '@react-pdf/renderer';
import { statusTone, toneColor, toneSoft, type Tone } from '../status';
import { COLOR, TYPE } from '../tokens';
import type { KeyValueItem } from '../types';

const s = StyleSheet.create({
  band: { backgroundColor: COLOR.navy, borderBottom: `2pt solid ${COLOR.orange}`, borderRadius: 3, paddingVertical: 4, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  bandTitle: { fontSize: TYPE.band, fontWeight: 700, color: COLOR.white },
  bandRight: { marginLeft: 'auto', fontSize: 7, color: COLOR.white },
  pill: { fontSize: 7, fontWeight: 700, borderRadius: 7, paddingVertical: 1.5, paddingHorizontal: 6 },
  card: { backgroundColor: COLOR.card, border: `0.8pt solid ${COLOR.line}`, borderRadius: 5, padding: 8, marginBottom: 8 },
  cardTitle: { fontSize: TYPE.band, fontWeight: 700, color: COLOR.navy, marginBottom: 4 },
  para: { fontSize: TYPE.body, color: COLOR.ink, lineHeight: 1.4, marginBottom: 4 },
  kvRow: { flexDirection: 'row', flexWrap: 'wrap' },
  kvItem: { paddingRight: 8, paddingBottom: 5 },
  kvLabel: { fontSize: 7, color: COLOR.muted },
  kvValue: { fontSize: TYPE.body, fontWeight: 500, color: COLOR.ink, marginTop: 1 },
  callout: { backgroundColor: COLOR.orangeSoft, borderLeft: `4pt solid ${COLOR.orange}`, paddingVertical: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  calloutLabel: { fontSize: 10, color: COLOR.ink },
  calloutValue: { fontSize: 13, fontWeight: 700, color: COLOR.navy, marginLeft: 12 },
});

/**
 * A navy section band with a white title, an orange underline, and optional small text on the right.
 * It never splits across pages, and it moves to the next page unless 90pt (the table head and the
 * first rows) fit under it. Put it and its table as siblings, not inside one wrapper View: inside a
 * wrapper the band is the first child and the layout sees no better place for it.
 */
export function SectionBand({ title, right }: { title: string; right?: string }) {
  return (
    <View style={s.band} wrap={false} minPresenceAhead={90}>
      <Text style={s.bandTitle}>{title}</Text>
      {right ? <Text style={s.bandRight}>{right}</Text> : null}
    </View>
  );
}

/** A status as a small coloured pill. The colour comes from the shared status map unless `tone` is given. */
export function StatusPill({ status, tone, dense }: { status: string; tone?: Tone; dense?: boolean }) {
  const t = tone ?? statusTone(status);
  return <Text style={[s.pill, { color: toneColor(t), backgroundColor: toneSoft(t) }, dense ? { fontSize: 6.2, paddingVertical: 1 } : {}]}>{status}</Text>;
}

/** A white card with a navy title and paragraphs of notes (or any children). */
export function NotesBox({ title = 'Notes', notes, children }: { title?: string; notes?: readonly string[]; children?: ReactNode }) {
  return (
    <View style={s.card} wrap={false}>
      <Text style={s.cardTitle}>{title}</Text>
      {(notes ?? []).map((n, i) => (
        <Text key={i} style={s.para}>
          {n}
        </Text>
      ))}
      {children}
    </View>
  );
}

/** A white card of label and value pairs in columns, such as the party details of a statement. */
export function KeyValue({ title, items, columns = 2 }: { title?: string; items: readonly KeyValueItem[]; columns?: 1 | 2 | 3 }) {
  return (
    <View style={s.card} wrap={false}>
      {title ? <Text style={s.cardTitle}>{title}</Text> : null}
      <View style={s.kvRow}>
        {items.map((it) => (
          <View key={it.label} style={[s.kvItem, { width: `${100 / columns}%` }]}>
            <Text style={s.kvLabel}>{it.label}</Text>
            <Text style={s.kvValue}>{it.value}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** A total call-out: a pale orange box with a 4pt orange left rule, such as "Total receivables ₹ 12,50,000". */
export function Callout({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.callout} wrap={false}>
      <Text style={s.calloutLabel}>{label}</Text>
      <Text style={s.calloutValue}>{value}</Text>
    </View>
  );
}
