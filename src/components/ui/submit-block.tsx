'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CircleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FILL_HASH_PREFIX, focusFill, type SubmitBlocker } from '@/lib/submit-block';

/**
 * The reason a Submit button is disabled: one short amber line with an exclamation icon, put
 * right beside the button. When the blocker has a `to`, the line is a link to the place where
 * the missing thing is filled. Amber, not red: red stays for real errors, and a disabled Submit
 * only means "not yet". Renders nothing when there is no blocker.
 */
export function SubmitBlockNote({
  blocker,
  className,
  id,
}: {
  blocker: SubmitBlocker | null;
  className?: string;
  /** Put the same id in the button's `aria-describedby`, so a screen reader reads the reason. */
  id?: string;
}) {
  if (!blocker) return null;
  const { reason, to } = blocker;
  const icon = <CircleAlert className="size-3.5 flex-none" strokeWidth={2} aria-hidden="true" />;
  const linkCls =
    'inline-flex min-w-0 items-center gap-1.5 rounded text-left underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/40';
  let body;
  if (typeof to === 'string' && to.startsWith('/') && (blocker.reload || to.startsWith('/api/'))) {
    body = (
      <a href={to} className={linkCls}>
        {icon}
        <span className="min-w-0">{reason}</span>
      </a>
    );
  } else if (typeof to === 'string' && to.startsWith('/')) {
    body = (
      <Link href={to} className={linkCls}>
        {icon}
        <span className="min-w-0">{reason}</span>
      </Link>
    );
  } else if (to) {
    body = (
      <button
        type="button"
        className={linkCls}
        onClick={(e) => {
          // Often sits inside a form or a clickable row.
          e.preventDefault();
          e.stopPropagation();
          if (typeof to === 'function') to();
          else focusFill(to);
        }}
      >
        {icon}
        <span className="min-w-0">{reason}</span>
      </button>
    );
  } else {
    body = (
      <span className="inline-flex min-w-0 items-center gap-1.5">
        {icon}
        <span className="min-w-0">{reason}</span>
      </span>
    );
  }
  return (
    <p
      id={id}
      role="status"
      data-submit-block=""
      className={cn('flex min-w-0 items-center text-[12.5px] font-medium leading-snug text-warning-text', className)}
    >
      {body}
    </p>
  );
}

/**
 * A page opened from a reason link made with `fillHref` carries `#fill=<id>`. This waits for that
 * field to render (pages load their data after the route change), focuses it, and then takes the
 * hash off the address. Mounted once for the whole app, beside `NotifiedHighlight`.
 */
export function FillTargetFocus() {
  const pathname = usePathname();
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hash = window.location.hash;
    if (!hash.startsWith(FILL_HASH_PREFIX)) return;
    const id = decodeURIComponent(hash.slice(FILL_HASH_PREFIX.length));
    let tries = 0;
    const find = window.setInterval(() => {
      tries += 1;
      const done = focusFill(id);
      if (!done && tries < 50) return;
      window.clearInterval(find);
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }, 100);
    return () => window.clearInterval(find);
  }, [pathname]);
  return null;
}
