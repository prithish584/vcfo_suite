'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { EmptyState } from '@/components/ui/empty-state';
import { Button } from '@/components/ui/button';
import { useApp } from '@/context/AppContext';
import { useMyAccess } from '@/hooks/use-my-access';
import { moduleForAppPath } from '@/lib/access/paths';
import { roleHomePath } from '@/lib/auth-routes';

/**
 * The page gate (docs/specs/access-control/PLAN.md): a staff page whose module the person was not
 * given shows one short line instead of the page. The API gate refuses the data anyway; this keeps
 * a typed or old link from opening an empty or broken page.
 */
export function AccessGate({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const { user } = useApp();
  const access = useMyAccess();
  const mod = moduleForAppPath(pathname);
  if (!mod || access.canOpen(mod)) return <>{children}</>;
  return (
    <EmptyState
      tone="notice"
      className="mx-auto mt-10 max-w-md"
      title="No access to this page"
      action={
        user ? (
          <Button asChild size="sm" variant="outline">
            <Link href={roleHomePath(user.role)}>Go to Today</Link>
          </Button>
        ) : null
      }
    />
  );
}
