import { Polygon, StyleSheet, Svg, Text, View } from '@react-pdf/renderer';
import type { Tone } from '../status';
import { toneColor } from '../status';
import { COLOR } from '../tokens';
import type { KpiData } from '../types';

const GAP = 8;
const s = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', marginRight: -GAP, marginBottom: 2 },
  cell: { paddingRight: GAP, paddingBottom: GAP },
  tile: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: COLOR.card, border: `0.8pt solid ${COLOR.line}`, borderRadius: 5, paddingVertical: 6, paddingHorizontal: 8 },
  icon: { width: 22, height: 22, borderRadius: 11, backgroundColor: COLOR.orange, alignItems: 'center', justifyContent: 'center', marginRight: 7 },
  dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: COLOR.white },
  iconText: { fontSize: 9, fontWeight: 700, color: COLOR.white },
  body: { flexShrink: 1 },
  label: { fontSize: 7.5, fontWeight: 700, color: COLOR.navy },
  value: { fontSize: 12.5, fontWeight: 700, color: COLOR.navy, marginTop: 1 },
  change: { flexDirection: 'row', alignItems: 'center', marginTop: 1 },
});

function Arrow({ up, colour }: { up: boolean; colour: string }) {
  return (
    <Svg width={7} height={7} viewBox="0 0 7 7" style={{ marginRight: 2 }}>
      <Polygon points={up ? '3.5,0.5 6.5,6 0.5,6' : '0.5,1 6.5,1 3.5,6.5'} fill={colour} />
    </Svg>
  );
}

/** One KPI tile: a white card with an orange circle icon, a label, a value and a change line. */
export function KpiTile({ label, value, change, trend = 'flat', tone, icon, negative }: KpiData) {
  const t: Tone = tone ?? (trend === 'up' ? 'positive' : trend === 'down' ? 'danger' : 'muted');
  return (
    <View style={s.tile} wrap={false}>
      <View style={s.icon}>
        {icon ? <Text style={s.iconText}>{icon}</Text> : <View style={s.dot} />}
      </View>
      <View style={s.body}>
        <Text style={s.label}>{label}</Text>
        <Text style={[s.value, negative ? { color: COLOR.danger } : {}]}>{value}</Text>
        {change ? (
          <View style={s.change}>
            {trend === 'flat' ? null : <Arrow up={trend === 'up'} colour={toneColor(t)} />}
            <Text style={{ fontSize: 7, fontWeight: 500, color: toneColor(t) }}>{change}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** A row of KPI tiles that wraps after `perRow` (default: all of them, at most 5). */
export function KpiRow({ tiles, perRow }: { tiles: readonly KpiData[]; perRow?: number }) {
  if (tiles.length === 0) return null;
  const n = Math.max(1, perRow ?? Math.min(tiles.length, 5));
  return (
    <View style={s.row} wrap={false}>
      {tiles.map((t) => (
        <View key={t.label} style={[s.cell, { width: `${100 / n}%` }]}>
          <KpiTile {...t} />
        </View>
      ))}
    </View>
  );
}
