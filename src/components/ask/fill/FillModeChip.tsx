'use client';

import { SegmentedPicker } from '@/components/admin/SegmentedPicker';
import { useFillMode, type FillMode } from './fill-mode';

const OPTIONS = [
  { value: 'manual' as FillMode, label: 'Check each page' },
  { value: 'auto' as FillMode, label: 'Fill all' },
];

/**
 * How Fill now runs, as one small switch on a fill card. "Check each page" (stored as `manual`)
 * types each step in front of the person and waits for "Looks good, next"; "Fill all" (stored as
 * `auto`) types each step the same way and saves it by itself. Both run in the browser, so every
 * value is typed on screen. The choice is remembered in this browser (staff only).
 */
export function FillModeChip() {
  const [mode, setMode] = useFillMode();
  return <SegmentedPicker value={mode} options={OPTIONS} onChange={setMode} ariaLabel="How to fill" size="sm" className="w-auto" />;
}
