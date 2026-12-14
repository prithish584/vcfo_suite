'use client';

import { Lock, Minus } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import {
  ACCESS_ACTIONS,
  ACCESS_ACTION_LABEL,
  ACCESS_GROUPS,
  ACCESS_LEVEL_LABEL,
  ACCESS_MODULES,
  SYSTEM_ROLE_NAME,
  FIRM_WIDE_MODULES,
  accessKey,
  levelAllows,
  levelCapFor,
  type AccessLevel,
} from '@/lib/access/catalog';
import { toggleAccessKey } from '@/lib/access/effective';

/**
 * The access checkbox grid (docs/specs/access-control/PLAN.md): one row per module, one column per
 * action, grouped as the sidebar is. Used by the role editor, Create person and a person's Access
 * dialog.
 *
 *  - `level` is the person's role (whose clients they see). Most boxes can be given to any role
 *    (Zoho profiles, Z4). A box that still needs a higher role shows a lock and the role it needs,
 *    so nothing is greyed out without a reason. "Whole firm" marks a box whose screen is not
 *    limited to the person's own clients.
 *  - `base` (a person's role keys) marks what differs from the role: "+" extra, "−" removed.
 *  - `editorKeys` (the admin's own keys) disables boxes the admin does not hold; null = all.
 */
export interface AccessGridProps {
  value: readonly string[];
  onChange: (keys: string[]) => void;
  level: AccessLevel;
  base?: readonly string[] | null;
  editorKeys?: readonly string[] | null;
  disabled?: boolean;
  className?: string;
}

const LEVEL_NEEDS: Record<AccessLevel, string> = {
  intern: 'Any role',
  manager: 'Works only for the Manager or Admin role',
  admin: 'Works only for the Admin role',
};

export function AccessGrid({ value, onChange, level, base, editorKeys, disabled, className }: AccessGridProps) {
  const on = new Set(value);
  const baseSet = base ? new Set(base) : null;
  const editorSet = editorKeys ? new Set(editorKeys) : null;

  return (
    <div className={cn('rounded-md border-fine', className)} role="group" aria-label="Module access">
      <table className="w-full border-separate border-spacing-0 text-[13px]">
        <thead>
          <tr className="bg-surface-sunken/60 text-[11px] uppercase tracking-wide text-ink-muted">
            <th className="sticky top-0 z-10 bg-surface-sunken px-3 py-2 text-left font-medium">Module</th>
            {ACCESS_ACTIONS.map((a) => (
              <th key={a} className="sticky top-0 z-10 w-[64px] bg-surface-sunken px-1 py-2 text-center font-medium">
                {ACCESS_ACTION_LABEL[a]}
              </th>
            ))}
          </tr>
        </thead>
        {ACCESS_GROUPS.map((group) => {
          const modules = ACCESS_MODULES.filter((m) => m.group === group.id);
          return (
            <tbody key={group.id}>
              <tr>
                <th colSpan={ACCESS_ACTIONS.length + 1} className="border-t border-line bg-surface px-3 pb-1 pt-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-ink-2">
                  {group.label}
                </th>
              </tr>
              {modules.map((m) => (
                <tr key={m.id} className="border-t border-line/60 hover:bg-surface-sunken/30">
                  <td className="px-3 py-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-ink">{m.label}</span>
                      {m.sensitive ? <Lock className="h-3 w-3 text-warning" aria-label="Sensitive" /> : null}
                      {FIRM_WIDE_MODULES.has(m.id) ? (
                        <span className="rounded-sm bg-surface-sunken px-1 text-[10.5px] font-medium text-ink-2" title="Shows data for the whole firm, not only this person's clients">
                          Whole firm
                        </span>
                      ) : null}
                    </div>
                    {m.hint ? <div className="text-[11.5px] text-ink-muted">{m.hint}</div> : null}
                  </td>
                  {ACCESS_ACTIONS.map((a) => {
                    // Zoho profiles (Z4): most boxes can be given to any role; `levelCapFor` keeps the
                    // few that still need a role (Profiles, People and the firm admin screens).
                    const min = levelCapFor(m, a);
                    if (!min) {
                      return (
                        <td key={a} className="text-center text-ink-faint" aria-hidden>
                          <Minus className="mx-auto h-3 w-3" strokeWidth={1.5} />
                        </td>
                      );
                    }
                    const key = accessKey(m.id, a);
                    const checked = on.has(key);
                    const levelOk = levelAllows(level, min);
                    const editorOk = !editorSet || editorSet.has(key);
                    const diff = baseSet && levelOk ? (checked && !baseSet.has(key) ? '+' : !checked && baseSet.has(key) ? '−' : null) : null;
                    const reason = !levelOk ? LEVEL_NEEDS[min] : !editorOk ? 'You do not have this yourself' : undefined;
                    return (
                      <td key={a} className="px-1 py-1.5 text-center" title={reason}>
                        <span className="relative inline-flex">
                          {!levelOk ? <Lock className="absolute -left-3 top-0.5 h-2.5 w-2.5 text-ink-faint" aria-hidden /> : null}
                          <Checkbox
                            checked={checked && levelOk}
                            disabled={disabled || !levelOk || !editorOk}
                            onCheckedChange={(next) => onChange(toggleAccessKey(value, key, next === true))}
                            aria-label={`${m.label}: ${ACCESS_ACTION_LABEL[a]}${reason ? ` (${reason})` : ''}`}
                          />
                          {diff ? (
                            <span
                              className={cn('absolute -right-2.5 -top-1.5 text-[11px] font-bold', diff === '+' ? 'text-positive' : 'text-danger')}
                              aria-label={diff === '+' ? 'Extra for this person' : 'Removed for this person'}
                            >
                              {diff}
                            </span>
                          ) : null}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

/** One short line under the grid: what level the person is at, and what the marks mean. */
export function AccessGridLegend({ level, showDiff }: { level: AccessLevel; showDiff?: boolean }) {
  return (
    <p className="text-[11.5px] text-ink-muted">
      Role: <span className="font-medium text-ink-2">{SYSTEM_ROLE_NAME[level]}</span> (sees {ACCESS_LEVEL_LABEL[level].toLowerCase()})
      {showDiff ? (
        <>
          {' · '}
          <span className="font-bold text-positive">+</span> extra for this person{' · '}
          <span className="font-bold text-danger">−</span> removed for this person
        </>
      ) : null}
      {' · '}
      <Lock className="inline h-3 w-3 text-warning" aria-hidden /> sensitive
    </p>
  );
}
