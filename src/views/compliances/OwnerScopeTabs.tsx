'use client';

import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { OWNER_SCOPES, OWNER_SCOPE_LABEL, type OwnerScope } from '@/views/compliances/owner-scope';

/** Underline tabs: Mine, Team, All. */
export function OwnerScopeTabs({ value, onChange }: { value: OwnerScope; onChange: (next: OwnerScope) => void }) {
  return (
    <SpectrumTabs
      variant="underline"
      label="Whose work"
      items={OWNER_SCOPES.map((key) => ({ key, label: OWNER_SCOPE_LABEL[key] }))}
      value={value}
      onChange={(k) => onChange(k as OwnerScope)}
    />
  );
}
