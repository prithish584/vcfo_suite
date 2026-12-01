'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useDeleteBook } from '@/hooks/use-mis';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { INPUT, LABEL } from './ui';

/**
 * Delete MIS (firm-wide admins): removes a whole client MIS with its months, uploads and files,
 * employees, versions, notes and sent-email records. The admin types the client name to confirm;
 * it cannot be undone.
 */
export function DeleteBookDialog({ book, open, onOpenChange, onDeleted }: { book: { id: string; orgName: string }; open: boolean; onOpenChange: (v: boolean) => void; onDeleted: () => void }) {
  const del = useDeleteBook();
  const [typed, setTyped] = useState('');
  const matches = typed.trim().replace(/\s+/g, ' ').toLowerCase() === book.orgName.trim().replace(/\s+/g, ' ').toLowerCase();
  const go = () =>
    del.mutate(
      { bookId: book.id, confirmName: typed },
      {
        onSuccess: () => {
          toastSuccess(`Deleted the MIS for ${book.orgName}`);
          setTyped('');
          onOpenChange(false);
          onDeleted();
        },
        onError: (e) => toastError('Could not delete', e.message),
      },
    );
  return (
    <Modal
      open={open}
      onOpenChange={(v) => {
        if (!v) setTyped('');
        onOpenChange(v);
      }}
      title={`Delete the MIS for ${book.orgName}?`}
      sub="Every month, uploaded file, employee, version, CFO note and sent-email record of this MIS is deleted. This cannot be undone."
      footer={
        <Button variant="destructive" onClick={go} disabled={!matches || del.isPending}>
          {del.isPending ? 'Deleting…' : 'Delete MIS'}
        </Button>
      }
    >
      <label className={LABEL}>
        {`Type ${book.orgName} to confirm`}
        <input className={INPUT} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </label>
    </Modal>
  );
}
