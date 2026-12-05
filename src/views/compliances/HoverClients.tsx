'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ClientDot } from '@/views/compliances/identity';

export interface HoverClient {
  /** Row key (unique in the list). */
  key: string;
  engagementId: string;
  name: string;
  href: string;
  /** Short status shown at the right (a chip or a word). */
  status?: ReactNode;
}

const OPEN_MS = 180;
const CLOSE_MS = 220;

/**
 * HOVER CLIENTS (owner taste pass, 4 Dec 2026): hover an item (a compliance on the calendar, a
 * registration box) and a small card lists the clients it applies to; a click opens that item
 * inside that client's record. Keyboard users open it with focus. The trigger keeps its own click.
 */
export function HoverClients({
  title,
  clients,
  children,
  side = 'bottom',
  align = 'start',
  className,
}: {
  title: ReactNode;
  clients: HoverClient[];
  /** The trigger element; rendered as is. */
  children: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => clear, [clear]);
  const openSoon = useCallback(() => {
    clear();
    timer.current = setTimeout(() => setOpen(true), OPEN_MS);
  }, [clear]);
  const closeSoon = useCallback(() => {
    clear();
    timer.current = setTimeout(() => setOpen(false), CLOSE_MS);
  }, [clear]);

  if (clients.length === 0) return <>{children}</>;

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Anchor asChild>
        <div
          className={cn('min-w-0', className)}
          onPointerEnter={(e) => e.pointerType !== 'touch' && openSoon()}
          onPointerLeave={(e) => e.pointerType !== 'touch' && closeSoon()}
          onFocus={openSoon}
          onBlur={closeSoon}
        >
          {children}
        </div>
      </PopoverPrimitive.Anchor>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={12}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onPointerEnter={clear}
          onPointerLeave={closeSoon}
          className="z-50 w-[280px] max-w-[calc(100vw-24px)] overflow-hidden rounded-md border border-line bg-surface-raised text-ink shadow-float outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0"
        >
          <div className="flex items-baseline justify-between gap-2 border-b border-line-soft px-3 py-2">
            <span className="min-w-0 truncate text-[13px] font-medium">{title}</span>
            <span className="flex-none text-[12px] tabular-nums text-ink-muted">
              {clients.length} {clients.length === 1 ? 'client' : 'clients'}
            </span>
          </div>
          <ul className="max-h-[50vh] overflow-y-auto py-1">
            {clients.map((c) => (
              <li key={c.key}>
                <Link
                  href={c.href}
                  className="flex items-center gap-2 px-3 py-1.5 text-[13px] hover:bg-surface-sunken focus-visible:bg-surface-sunken focus-visible:outline-none"
                >
                  <ClientDot id={c.engagementId} />
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  {c.status ?? null}
                  <ChevronRight className="h-3.5 w-3.5 flex-none text-ink-faint" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
