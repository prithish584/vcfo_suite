import { StyleSheet, Text, View, type Styles } from '@react-pdf/renderer';
import { formatCell, isNegative } from '../format';
import { alignOf, type TableRow } from '../rows';
import { COLOR, TYPE } from '../tokens';
import type { CellValue, DocColumn } from '../types';
import { StatusPill } from './parts';

type Style = Styles[string];

export type DataTableProps = {
  columns: readonly DocColumn[];
  rows: readonly TableRow[];
  /** The heading colour: orange with white text (lists, statements) or navy (dashboards). Default orange. */
  head?: 'orange' | 'navy';
  /** `dense` shrinks type and padding for dashboards. Default `normal` (8.5pt body). */
  density?: 'normal' | 'dense';
  /** Alternate row shading. Default true. */
  zebra?: boolean;
  /** Shown when there are no rows. */
  emptyText?: string;
};

const s = StyleSheet.create({
  table: { backgroundColor: COLOR.card, border: `0.8pt solid ${COLOR.line}`, borderRadius: 4, overflow: 'hidden' },
  row: { flexDirection: 'row', borderBottom: `0.4pt solid ${COLOR.line}` },
  cell: { paddingHorizontal: 5, justifyContent: 'center' },
  group: { backgroundColor: COLOR.subtotal, borderLeft: `2.5pt solid ${COLOR.orange}`, borderBottom: `0.4pt solid ${COLOR.line}`, paddingHorizontal: 6 },
  gap: { height: 8 },
  empty: { color: COLOR.muted, textAlign: 'center', paddingVertical: 14 },
});

const sizes = {
  normal: { body: TYPE.body, head: TYPE.head, padV: 3.6 },
  dense: { body: TYPE.bodyDense, head: TYPE.headDense, padV: 1.8 },
} as const;

const weightOf = (c: DocColumn) => c.width ?? 1;

/** The cells of one row as flexible columns sharing the table's width by `width` weight. */
function CellView({ column, value, size, bold, tone }: { column: DocColumn; value: CellValue; size: number; bold: boolean; tone?: 'total' | 'plain' }) {
  // An empty cell in a subtotal or total row stays blank; in a data row it shows a dash.
  const blank = bold && (value === null || value === undefined);
  const align = alignOf(column);
  const text = blank ? '' : formatCell(value, column.kind);
  const outer: Style = { flexGrow: weightOf(column), flexBasis: 0, minWidth: 0, alignItems: align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start' };
  if (column.kind === 'status' && text) {
    return (
      <View style={[s.cell, outer]}>
        <StatusPill status={text} dense={size < 8} />
      </View>
    );
  }
  const red = isNegative(value) && column.kind !== 'text';
  return (
    <View style={[s.cell, outer]}>
      <Text style={{ fontSize: size, fontWeight: bold ? 700 : 400, textAlign: align, color: red ? COLOR.danger : tone === 'total' ? COLOR.navy : COLOR.ink }}>{text}</Text>
    </View>
  );
}

function Row({ row, columns, size, padV, shade }: { row: TableRow; columns: readonly DocColumn[]; size: number; padV: number; shade: boolean }) {
  if (row.type === 'group') {
    return (
      <View style={[s.group, { paddingVertical: padV + 1 }]} wrap={false} minPresenceAhead={40}>
        <Text style={{ fontSize: size, fontWeight: 700, color: COLOR.navy }}>{row.label}</Text>
      </View>
    );
  }
  const role = row.type ?? 'data';
  const extra: Style =
    role === 'total'
      ? { backgroundColor: COLOR.white, borderTop: `1.2pt solid ${COLOR.navy}`, borderBottom: 'none' }
      : role === 'subtotal'
        ? { backgroundColor: COLOR.subtotal }
        : { backgroundColor: shade ? COLOR.rowAlt : COLOR.card };
  return (
    <View style={[s.row, extra, { paddingVertical: padV }]} wrap={false}>
      {columns.map((c) => (
        <CellView key={c.key} column={c} value={row.cells[c.key]} size={size} bold={role !== 'data'} tone={role === 'total' ? 'total' : 'plain'} />
      ))}
    </View>
  );
}

/**
 * The table every SBC document uses: a coloured head that repeats on each page, zebra rows, figures
 * right-aligned (negatives in red), text that wraps rather than clips, group headings, subtotal rows
 * and a total row under a navy rule. A row is never split across pages.
 */
export function DataTable({ columns, rows, head = 'orange', density = 'normal', zebra = true, emptyText = 'No records for this period.' }: DataTableProps) {
  const z = sizes[density];
  const headFill = head === 'navy' ? COLOR.navy : COLOR.orange;
  let dataIndex = 0;
  // The gap under the table is a spacer, not a margin: the layout ignores a margin when it checks that
  // a section band has room for the table under it, which left bands alone at the foot of a page.
  return (
    <>
      <View style={s.table}>
        <View fixed style={[s.row, { backgroundColor: headFill, borderBottom: 'none', paddingVertical: z.padV + 1 }]}>
          {columns.map((c) => {
            const a = alignOf(c);
            return (
              <View key={c.key} style={[s.cell, { flexGrow: weightOf(c), flexBasis: 0, minWidth: 0 }]}>
                <Text style={{ fontSize: z.head, fontWeight: 700, color: COLOR.white, textAlign: a }}>{c.label}</Text>
              </View>
            );
          })}
        </View>
        {rows.length === 0 ? <Text style={[s.empty, { fontSize: z.body }]}>{emptyText}</Text> : null}
        {rows.map((r, i) => {
          const isData = r.type === undefined || r.type === 'data';
          const shade = zebra && isData && dataIndex % 2 === 1;
          if (isData) dataIndex += 1;
          if (r.type === 'group') dataIndex = 0;
          return <Row key={i} row={r} columns={columns} size={z.body} padV={z.padV} shade={shade} />;
        })}
      </View>
      <View style={s.gap} />
    </>
  );
}
