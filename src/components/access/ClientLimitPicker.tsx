'use client';

import { useMemo, useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { useApp } from '@/context/AppContext';
import { engagementDbId } from '@/lib/projects/legacy-engagement-ids';

/**
 * Roles plus (owner Q4): limit a manager or project lead to chosen clients. `null` means every
 * client their level reaches; a list holds engagement database ids. The server applies the limit
 * in the engagement scope, so this only picks it.
 */
export function ClientLimitPicker({
  value,
  onChange,
  disabled,
}: {
  value: string[] | null;
  onChange: (next: string[] | null) => void;
  disabled?: boolean;
}) {
  const { engagements } = useApp();
  const [query, setQuery] = useState('');
  const clients = useMemo(
    () =>
      engagements
        .map((e) => ({ id: engagementDbId(e.id), name: e.companyName?.trim() || 'Untitled client' }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [engagements],
  );
  const picked = new Set(value ?? []);
  const q = query.trim().toLowerCase();
  const shown = q ? clients.filter((c) => c.name.toLowerCase().includes(q)) : clients;

  const toggle = (id: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(id);
    else next.delete(id);
    onChange([...next]);
  };

  return (
    <div className="flex flex-col gap-2">
      <SpectrumTabs
        label="Clients"
        items={[
          { key: 'all', label: 'All clients' },
          { key: 'chosen', label: 'Chosen clients', count: value ? value.length : undefined },
        ]}
        value={value ? 'chosen' : 'all'}
        onChange={(k) => onChange(k === 'all' ? null : [...picked])}
      />
      {value ? (
        <>
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search clients" aria-label="Search clients" disabled={disabled} />
          <div className="max-h-[38vh] overflow-y-auto rounded-md border border-line">
            {shown.length === 0 ? (
              <p className="px-3 py-3 text-[13px] text-ink-muted">No clients</p>
            ) : (
              shown.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2.5 border-b border-line-soft px-3 py-2 text-[14px] last:border-b-0 hover:bg-hover">
                  <Checkbox checked={picked.has(c.id)} disabled={disabled} onCheckedChange={(on) => toggle(c.id, on === true)} />
                  <span className="min-w-0 truncate">{c.name}</span>
                </label>
              ))
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
