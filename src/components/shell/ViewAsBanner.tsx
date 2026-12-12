'use client';

import { useState } from 'react';
import { Eye, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useApp } from '@/context/AppContext';
import { toastError } from '@/lib/toast-errors';
import { goToAppPage } from '@/lib/app-home-nav';

/**
 * View as a user (roles plus, owner Q4): one strip at the top of every page while a firm admin
 * views the app as someone. The view is read only (the server refuses every write) and Stop
 * returns the admin to their own workspace.
 */
export function ViewAsBanner() {
  const { user } = useApp();
  const [stopping, setStopping] = useState(false);
  if (!user?.viewAs) return null;

  const stop = async () => {
    setStopping(true);
    try {
      const res = await fetch('/api/access/view-as', { method: 'DELETE' });
      if (!res.ok) throw new Error('stop_failed');
      // A full load: the proxy sends the admin to their own home now the cookie is gone.
      goToAppPage('/');
    } catch {
      setStopping(false);
      toastError('Could not stop', 'Try again.');
    }
  };

  return (
    <div
      role="status"
      className="flex items-center justify-center gap-3 border-b border-line bg-brand-soft px-4 py-1.5 text-[13px] text-ink"
    >
      <Eye className="h-4 w-4 shrink-0 text-brand" aria-hidden />
      <span className="min-w-0 truncate">
        Viewing as <span className="font-medium">{user.name}</span> · read only
      </span>
      <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5" disabled={stopping} onClick={() => void stop()}>
        {stopping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        Stop
      </Button>
    </div>
  );
}
