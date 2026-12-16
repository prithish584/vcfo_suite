import { stateName } from '@/data/state-rules';
import { parseKey } from './keys';

/**
 * The words a page shows for a branch key: "Karnataka" for a state's own copy, the branch's name
 * for a branch's own copy, and null for the company's own filing, which needs no label.
 */
export function placeLabel(key: string | null | undefined, branchNames: ReadonlyMap<string, string>): string | null {
  const parsed = parseKey(key ?? '');
  if (!parsed || parsed.kind === 'company') return null;
  if (parsed.kind === 'state') return stateName(parsed.stateCode);
  return branchNames.get(parsed.branchId) ?? 'Branch';
}
