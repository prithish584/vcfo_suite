'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { tabStateClass } from '@/components/ui/tab-classes';
import { cn } from '@/lib/utils';
import { SUPER_AUDIT_TABS, activeShellTab, documentsTabs, type ShellTabLink } from './shell-tab-links';

/**
 * An underline tab row whose tabs are routes (one sidebar item, several pages). It draws only on
 * the tab pages themselves. Same look as `SpectrumTabs variant="underline"`.
 */
export function ShellTabLinks({ label, tabs }: { label: string; tabs: ShellTabLink[] }) {
  const pathname = usePathname() ?? '';
  const active = activeShellTab(pathname, tabs);
  if (!active) return null;
  return (
    <nav aria-label={label} className="mb-4 flex max-w-full items-end gap-1.5 overflow-x-auto border-b-1.5 border-line [scrollbar-width:none]">
      {tabs.map((t) => {
        const on = t.href === active.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? 'page' : undefined}
            className={cn('-mb-[1.5px] inline-flex h-10 items-center whitespace-nowrap rounded-t-md px-2.5 text-[14px] transition-colors', tabStateClass(on))}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Vault and Knowledge bank, the tabs of the Documents sidebar item. */
export function DocumentsTabs({ base }: { base: string }) {
  return <ShellTabLinks label="Documents" tabs={documentsTabs(base)} />;
}

/** Firm and Client, the tabs of the super admin's Audit item. The firm admin sees no row. */
export function SuperAuditTabs() {
  const { user } = useApp();
  if (user?.role !== 'super_admin') return null;
  return <ShellTabLinks label="Audit" tabs={SUPER_AUDIT_TABS} />;
}
