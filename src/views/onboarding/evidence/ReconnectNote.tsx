'use client';

import { buttonVariants } from '@/components/ui/button-variants';

/**
 * The evidence step reads SharePoint as the person who started it. When their Microsoft 365
 * connection cannot refresh, it says so and opens Settings > Connections, where they reconnect.
 */
export function ReconnectNote({ href, children }: { href: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border-1.5 border-line bg-surface-raised px-3 py-2" role="status">
      <span className="min-w-0 flex-1 text-[13px] text-ink">
        {children ?? 'Reconnect Microsoft 365 to read SharePoint. The app reads the client folder as you.'}
      </span>
      <a href={href} className={buttonVariants({ size: 'sm' })}>
        Reconnect Microsoft 365
      </a>
    </div>
  );
}
