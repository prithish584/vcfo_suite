import type { ServiceLine } from '@/lib/mis/model';
import { lineLabel } from './lines';

/**
 * The options of a "service line" picker (owner, 1 Dec 2026: the picker should read as SBC's four
 * lines). Revenue lines come first, by their order; overhead pools such as Corporate, where
 * back-office staff sit, follow in their own group so they are not mistaken for a service line.
 */
export function LineOptions({ lines }: { lines: ServiceLine[] }) {
  const sorted = [...lines].sort((a, b) => a.sort - b.sort);
  const revenue = sorted.filter((l) => l.kind === 'line');
  const pools = sorted.filter((l) => l.kind !== 'line');
  const option = (l: ServiceLine) => (
    <option key={l.id} value={l.id}>
      {lineLabel(l)}
    </option>
  );
  return (
    <>
      {revenue.map(option)}
      {pools.length ? <optgroup label="Overhead pool (not a service line)">{pools.map(option)}</optgroup> : null}
    </>
  );
}
