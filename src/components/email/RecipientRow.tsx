'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { isEmailAddress, splitTypedRecipients } from '@/lib/email/recipient-input';
import { toastError } from '@/lib/toast-errors';

/**
 * One To, Cc or Bcc line of a compose dialog: the people as removable chips, then a box that takes a
 * known name, a pasted list or any email address, with the contacts as suggestions. Shared by the
 * receivables compose dialogs and the MIS send dialog.
 */

type Field = 'to' | 'cc' | 'bcc';
export type Recipient = { name: string; email: string };

export function RecipientRow({
  field,
  label,
  people,
  contacts,
  onChange,
  idPrefix = 'rcv',
}: {
  field: Field;
  label: string;
  people: Recipient[];
  contacts: Recipient[];
  onChange: (next: Recipient[]) => void;
  /** Keeps the input and suggestion ids apart when two features' rows share a page. */
  idPrefix?: string;
}) {
  const [text, setText] = useState('');
  const add = (raw: string) => {
    // A whole known name ("Yash Babbar") first, before the text is split at spaces and commas.
    const named = contacts.find((c) => c.name && c.name.toLowerCase() === raw.trim().toLowerCase());
    const tokens = named ? [named.email] : splitTypedRecipients(raw);
    if (!tokens.length) return;
    const next = [...people];
    const bad: string[] = [];
    for (const t of tokens) {
      const known = contacts.find((c) => c.email.toLowerCase() === t.toLowerCase() || c.name.toLowerCase() === t.toLowerCase());
      const email = known?.email ?? t;
      if (!isEmailAddress(email)) {
        bad.push(t);
        continue;
      }
      if (!next.some((p) => p.email.toLowerCase() === email.toLowerCase())) next.push({ name: known?.name ?? '', email });
    }
    onChange(next);
    setText(bad.join(' '));
    if (bad.length) toastError('Not an email address', bad.join(', '));
  };
  const listId = `${idPrefix}-contacts-${field}`;
  return (
    <div className="flex items-start gap-2 border-b border-line-soft py-1.5">
      <label htmlFor={`${idPrefix}-rcpt-${field}`} className="w-9 flex-none pt-1.5 text-[12px] text-ink-muted">
        {label}
      </label>
      <div className="flex min-w-0 flex-1 flex-wrap gap-1">
        {people.map((p, n) => (
          <span key={p.email} className="inline-flex max-w-full items-center gap-1 rounded-full border border-line bg-surface-sunken py-0.5 pl-2.5 pr-1 text-[12px]" title={p.email}>
            <span className="truncate">{p.name || p.email}</span>
            <button type="button" className="grid h-4 w-4 place-items-center rounded-full text-ink-muted hover:bg-line hover:text-ink" aria-label={`Remove ${p.name || p.email}`} onClick={() => onChange(people.filter((_, i) => i !== n))}>
              <X className="h-3 w-3" aria-hidden />
            </button>
          </span>
        ))}
        <input
          id={`${idPrefix}-rcpt-${field}`}
          list={listId}
          value={text}
          placeholder={people.length ? '' : 'Add a name or any email'}
          className="h-7 min-w-[160px] flex-1 bg-transparent text-[13px] outline-none placeholder:text-ink-faint"
          onChange={(e) => {
            const v = e.target.value;
            // A pick from the suggestions arrives as the full "Name <email>" text.
            if (contacts.some((c) => `${c.name} <${c.email}>` === v)) {
              add(v);
              return;
            }
            setText(v);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
              e.preventDefault();
              add(text);
            } else if (e.key === 'Backspace' && !text && people.length) onChange(people.slice(0, -1));
          }}
          onBlur={() => text.trim() && add(text)}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData('text');
            if (/[,;\s]/.test(pasted.trim())) {
              e.preventDefault();
              add(pasted);
            }
          }}
        />
        <datalist id={listId}>
          {contacts.map((c) => (
            <option key={c.email} value={`${c.name} <${c.email}>`} />
          ))}
        </datalist>
      </div>
    </div>
  );
}
