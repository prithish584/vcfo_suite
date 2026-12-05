import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { lr } from './theme';

/**
 * "Rules and checks" (owner taste pass): the state-rules tracker and the form-layout checks used to
 * be two separate links from Labour registers. They now share one entry and switch with this pair
 * of tabs; `?codes=1` and `?verify=1` stay as their addresses.
 */
export function ChecksNav({ shellBase, active }: { shellBase: string; active: 'codes' | 'verify' }) {
  const tab = (key: 'codes' | 'verify', label: string) => (
    <Link
      href={`${shellBase}/labour-registers?${key}=1`}
      aria-current={active === key ? 'page' : undefined}
      className={cn(active === key ? lr.secondary : lr.quiet, 'h-9 px-3.5 text-[13px]')}
    >
      {label}
    </Link>
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={`${shellBase}/labour-registers`} className={cn(lr.link, 'mr-2')}>
        <ArrowLeft className="size-4" strokeWidth={1.8} aria-hidden={true} />
        Labour registers
      </Link>
      <nav aria-label="Rules and checks" className="flex gap-2">
        {tab('codes', 'State rules')}
        {tab('verify', 'Form layouts')}
      </nav>
    </div>
  );
}
