'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { misCall, misKeys } from '@/hooks/use-mis';
import { DEMO_BOOK_NAMES } from '@/lib/mis/demo-book-names';
import { toastError } from '@/lib/toast-errors';

/**
 * "Load demo books" / "Remove demo books" for firm-wide admins (owner, 3 Dec 2026): creates the
 * three demo MIS books one request at a time, so each request stays short on the live server, or
 * deletes them again. Removing asks for a second click. `bookNames` are the books in the list now.
 */
export function DemoBooksButton({ bookNames, onLoaded }: { bookNames: string[]; onLoaded?: (bookId: string) => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const present = DEMO_BOOK_NAMES.filter((n) => bookNames.includes(n));

  const load = async () => {
    let first: string | null = null;
    try {
      for (let i = 0; i < DEMO_BOOK_NAMES.length; i++) {
        setBusy(`Loading ${i + 1} of ${DEMO_BOOK_NAMES.length}…`);
        const r = await misCall<{ bookId: string }>('/api/mis/demo-books', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ index: i }) });
        first ??= r.bookId;
        await qc.invalidateQueries({ queryKey: misKeys.books });
      }
      if (first) onLoaded?.(first);
    } catch (e) {
      toastError('The demo books could not be loaded', e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    setBusy('Removing…');
    try {
      await misCall('/api/mis/demo-books', { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: misKeys.books });
    } catch (e) {
      toastError('The demo books could not be removed', e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  if (busy) {
    return (
      <Button variant="quiet" size="sm" disabled>
        {busy}
      </Button>
    );
  }
  return present.length === DEMO_BOOK_NAMES.length ? (
    <Button variant="quiet" size="sm" onClick={remove} onBlur={() => setConfirming(false)} title="Deletes the three demo books only">
      {confirming ? 'Click again to remove' : 'Remove demo books'}
    </Button>
  ) : (
    <Button variant="quiet" size="sm" onClick={load} title="Creates three demo MIS books with invented figures">
      Load demo books
    </Button>
  );
}
