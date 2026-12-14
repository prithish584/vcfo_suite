'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { withSignName } from '@/lib/receivables/sign-name';
import { alreadySentHits } from '@/lib/receivables/sent-receipts';
import { depositsSectionHtml, emailRows, summaryEmailHtml, withDepositsSection } from '@/lib/receivables/summary-email';
import type { DepositsSection as DepositsPayload } from '@/lib/receivables/deposits';
import { Checkbox } from '@/components/ui/checkbox';
import { collectionsReport, type CollectionsPeriod } from '@/lib/receivables/collections';
import { collectionsEmailHtml, collectionsEmailSubject } from '@/lib/receivables/collections-email';
import { InvoicesInEmail, RemovableRows, type RemovedItem } from './compose/InvoicesInEmail';
import { useKeepSignName } from '@/hooks/use-receivables-v2';
import { SignNameField } from './SignNameField';
import { ChevronDown, X } from 'lucide-react';
import { RecipientRow } from '@/components/email/RecipientRow';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker, focusFill } from '@/lib/submit-block';
import { toastError, toastInfo, toastLoading, toastSuccess } from '@/lib/toast-errors';
import type { EmailRecipient } from '@/lib/receivables/model';
import type { ManagerSheetDto } from '@/lib/receivables/wire';
import { summarySendOutcome, useOutlookStatus, useSendSummary, useSummary, type useReceivablesActions } from '@/hooks/use-receivables';
import { cn } from '@/lib/utils';
import { stamp } from '../format';

/**
 * Send email: the summary in the finance team's format, built from the live sheet, sent from the
 * sender's own Outlook (owner, 17 Nov 2026). Each card is one email: a client partner gets their own,
 * holding only the invoices of their own clients; the leaders share one email with all of them in To,
 * so each leader sees who else got it (owner, 19 Nov 2026); anyone else gets the whole sheet on their
 * own card. Each card has its own Cc, subject and editable body. An invoice removed with ✕ leaves
 * every email of the send; the Removed panel puts it back in every email or in one email only
 * (owner, 19 Nov 2026). A client partner is never allowed in Cc or in the leaders' To. No Excel
 * file is ever attached. The receivables update can carry a separate security deposits section
 * (owner, 23 Nov 2026), the sheet's saved deposits table (kept on the Sheet tab), shown in the
 * email as the leaders get it and left out with one tick box; it
 * goes on the leaders' email only, and only while everyone on that email is a leader. A received
 * invoice a person already got shows amber as a warning only; it never stops the send (owner, 23 Nov 2026).
 */

export const OUTLOOK_CONNECT_HREF = '/api/outlook/connect?return=/receivables/manager';

/** One email of the batch: a client partner's own invoices, or the whole sheet for anyone else. */
type Draft = {
  key: string;
  kind: 'partner' | 'full';
  partnerId?: string;
  /** One person, or every leader on the leaders' card. */
  to: EmailRecipient[];
  cc: EmailRecipient[];
  subject: string;
  html: string;
  invoiceCount: number | null;
  slug?: string;
  alsoClientKeys?: string[];
};

/** Send email on the Collections tab (owner, 19 Nov 2026): the tab's filters, for the Collections report. */
export type CollectionsSend = { today: string; period: CollectionsPeriod; periodLabel: string; partnerId: string | null; client: string | null; countOpenLate: boolean };

const firstName = (r: EmailRecipient) => (r.name || r.email.split('@')[0] || 'there').trim().split(/\s+/)[0];
/** The key of the one email all the leaders share. */
const LEADERS = 'leaders';

/**
 * Opens one person's card by pressing its tab in the left list (which keeps the edited body of the
 * card in view, as a click there does), then moves to a field on that card once it has rendered.
 */
function openCardAt(key: string, fieldId: string) {
  document.getElementById(`rcv-tab-${key}`)?.click();
  window.setTimeout(() => focusFill(fieldId), 0);
}

const lower = (e: string) => e.toLowerCase();

export function ComposeSummary({
  data,
  actions: _actions,
  invoiceIds,
  collections,
  onClose,
}: {
  data: ManagerSheetDto;
  actions: ReturnType<typeof useReceivablesActions>;
  /** Only these invoices (picked on the sheet); every partner gets only the picked ones they own. */
  invoiceIds?: string[];
  /** Set on the Collections tab: each email is the Collections report, not the receivables update. */
  collections?: CollectionsSend;
  onClose: () => void;
}) {
  const summary = useSummary(data.sheet.id, true, invoiceIds);
  const outlook = useOutlookStatus();
  const send = useSendSummary(data.sheet.id);
  const body = useRef<HTMLDivElement>(null);
  const [people, setPeople] = useState<EmailRecipient[]>([]);
  // The dialog opens with every client partner who has open invoices already picked (owner, 17 Nov 2026).
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || !summary.data) return;
    prefilled.current = true;
    setPeople(summary.data.partnerDrafts.filter(partnerHasMail).map((p) => ({ name: p.name, email: p.email })));
  }, [summary.data]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [active, setActive] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(true);
  const s = summary.data;
  /**
   * The Collections report one email holds: a client partner's email only that partner's invoices
   * (and nothing when the tab is filtered to another partner); any other email the tab's filters.
   */
  const reportFor = (partnerId?: string) => {
    if (!collections) return null;
    const none = partnerId && collections.partnerId !== null && collections.partnerId !== partnerId;
    return collectionsReport(data.invoices, { ...collections, partnerId: none ? '__none__' : (partnerId ?? collections.partnerId) });
  };
  const collectionsPartners = new Set(collections ? (reportFor()?.rows ?? []).map((r) => r.partnerId).filter(Boolean) : []);
  /** A partner with something to send: open invoices (the update) or invoices in the report. */
  const partnerHasMail = (p: { partnerId: string; invoiceCount: number }) => (collections ? collectionsPartners.has(p.partnerId) : p.invoiceCount > 0);
  const partnerNameOf = (id: string | null) => (id ? (data.partners.find((p) => p.id === id)?.name ?? 'A removed partner') : 'No partner');
  const subjectFor = (partnerId?: string, greetName?: string) =>
    collections && s ? collectionsEmailSubject({ report: reportFor(partnerId)!, today: collections.today, periodLabel: collections.periodLabel, greetName, sheetName: data.sheet.clientOrgName, template: s.collectionsTemplate }) : (s?.subject ?? '');
  // "Your name" (owner, 18 Nov 2026): fills "Regards, <name>" in every draft; saved on the profile.
  const [sign, setSign] = useState('');
  const keepSign = useKeepSignName();
  useEffect(() => {
    if (s?.signName && !sign) setSign(s.signName);
    // Only the first load fills the box; after that it is the person's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s?.signName]);
  const changeSign = (name: string) => {
    setSign(name);
    if (!name.trim()) return;
    const el = body.current;
    const live = el && current ? el.innerHTML : null;
    setDrafts((d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, { ...v, html: withSignName(current && k === current.key && live !== null ? live : v.html, name) }])));
  };
  const isLeader = (email: string) => Boolean(s?.leaders.some((l) => lower(l.email) === lower(email)));
  const partnerEmails = new Set((s?.partnerDrafts ?? []).map((p) => lower(p.email)));
  // Invoices taken out of every email of this send (owner, 19 Nov 2026); the sheet does not change.
  const [removed, setRemoved] = useState<string[]>([]);
  // Removed invoices put back in one email only, by the email's key (owner, 19 Nov 2026).
  const [backIn, setBackIn] = useState<Record<string, string[]>>({});
  /** What one email leaves out: every removed invoice except the ones put back in it. */
  const outOf = (key: string, rm = removed, back = backIn) => rm.filter((id) => !(back[key] ?? []).includes(id));
  // People added to the leaders' email by hand; a client partner never joins it.
  const [joined, setJoined] = useState<string[]>([]);
  const inGroup = (email: string) => !partnerEmails.has(lower(email)) && (isLeader(email) || joined.includes(lower(email)));

  // The security deposits section (owner, 23 Nov 2026): on the leaders' email of the update only.
  const [withDeposits, setWithDeposits] = useState(true);
  const savedDeposits: DepositsPayload | null = (withDeposits && summary.data?.deposits) || null;
  // Leaders only: the section is in the email only while everyone on the leaders' email is a leader.
  const leadersCard = drafts[LEADERS];
  const depositsOutsiders = leadersCard ? [...leadersCard.to, ...leadersCard.cc].filter((r) => !isLeader(r.email)) : [];
  const depositsBlocked = !collections && savedDeposits !== null && depositsOutsiders.length > 0;
  const depositsNow: DepositsPayload | null = collections || depositsBlocked ? null : savedDeposits;

  const signed = (html: string) => (sign.trim() ? withSignName(html, sign) : html);
  /** The body of one email, rebuilt from the live rows without the removed invoices. */
  const bodyFor = (d: Pick<Draft, 'key' | 'to' | 'slug' | 'alsoClientKeys' | 'partnerId'>, out: string[]) => {
    if (!s) return '';
    const greetName = d.key === LEADERS || !d.to[0] ? 'Team' : firstName(d.to[0]).replace(/[<>&"]/g, '');
    if (collections)
      return signed(
        collectionsEmailHtml({
          report: reportFor(d.partnerId)!,
          today: collections.today,
          periodLabel: collections.periodLabel,
          signerName: sign.trim() || s.signName || '',
          greetName,
          sheetName: data.sheet.clientOrgName,
          partnerName: partnerNameOf,
          showPartners: !d.partnerId,
          template: s.collectionsTemplate,
        }),
      );
    const html = summaryEmailHtml({
      rows: s.rows.filter((r) => !out.includes(r.id)),
      today: s.today,
      liveUrl: '',
      signerName: sign.trim() || s.signName || '',
      partnerSlug: d.slug,
      alsoClientKeys: d.alsoClientKeys,
      picked: s.picked,
      template: s.template,
      sheetName: data.sheet.clientOrgName,
      // The leaders' email greets the team; every other email greets its own person.
      greetName: d.key === LEADERS || !d.to[0] ? 'Team' : firstName(d.to[0]).replace(/[<>&"]/g, ''),
      // Each row carries its invoice id for ✕ in the email; the route removes it before sending.
      marks: true,
      deposits: d.key === LEADERS ? depositsNow : null,
    });
    return signed(html);
  };
  // A card per partner and per other person, and one card for every leader together.
  useEffect(() => {
    if (!s) return;
    setDrafts((prev) => {
      const next: Record<string, Draft> = {};
      const group = people.filter((r) => inGroup(r.email));
      if (group.length) {
        const base = { key: LEADERS, to: group };
        next[LEADERS] = prev[LEADERS] ? { ...prev[LEADERS], to: group } : { ...base, kind: 'full', cc: [], subject: subjectFor(undefined, 'Team'), html: bodyFor(base, outOf(LEADERS)), invoiceCount: null };
      }
      for (const r of people) {
        const key = lower(r.email);
        if (inGroup(r.email)) continue;
        if (prev[key]) {
          next[key] = prev[key];
          continue;
        }
        const p = s.partnerDrafts.find((x) => lower(x.email) === key);
        const to = [p ? { name: p.name, email: p.email } : r];
        const shape = { key, to, slug: p?.slug, alsoClientKeys: p?.alsoClientKeys, partnerId: p?.partnerId };
        const subject = subjectFor(p?.partnerId, firstName(to[0]!));
        next[key] = p
          ? { ...shape, kind: 'partner', partnerId: p.partnerId, cc: [], subject, html: bodyFor(shape, outOf(key)), invoiceCount: p.invoiceCount }
          : { ...shape, kind: 'full', cc: [], subject, html: bodyFor(shape, outOf(key)), invoiceCount: null };
      }
      return next;
    });
    // `sign`, `removed` and `backIn` are read when a card is made; later changes go through changeSign and the ✕ and ↺ handlers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, s, joined]);
  const keys = [LEADERS, ...people.filter((r) => !inGroup(r.email)).map((r) => lower(r.email))].filter((k) => drafts[k]);
  /** The invoices an email holds (removed ones included), the ones it still holds, and its already-sent ones. */
  const draftRows = (d: Draft) => (s && !collections ? emailRows({ rows: s.rows, today: s.today, partnerSlug: d.slug, alsoClientKeys: d.alsoClientKeys, picked: s.picked }) : []);
  const keptIds = (d: Draft) => draftRows(d).filter((r) => !outOf(d.key).includes(r.id)).map((r) => r.id);
  const hitsOf = (d: Draft) => (s ? alreadySentHits(s.alreadySent, keptIds(d), [...d.to, ...d.cc].map((c) => c.email)) : []);
  /** The invoices behind the hits, each once: one invoice sent to four leaders is one invoice to remove. */
  const hitInvoices = (d: Draft) => new Set(hitsOf(d).map((h) => h.invoiceId)).size;
  /** Rebuilds the bodies of the emails that hold the invoice, from the new removed and put-back lists. */
  const applyOut = (id: string, rm: string[], back: Record<string, string[]>, only?: string) => {
    setRemoved(rm);
    setBackIn(back);
    setDrafts((all) => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, (!only || k === only) && draftRows(v).some((r) => r.id === id) ? { ...v, html: bodyFor(v, outOf(k, rm, back)) } : v])));
  };
  const without = (back: Record<string, string[]>, id: string, key?: string) =>
    Object.fromEntries(Object.entries(back).map(([k, ids]) => [k, !key || k === key ? ids.filter((x) => x !== id) : ids]));
  /**
   * ✕ on a row of the email in view. An invoice put back in this email only leaves this email again;
   * any other invoice leaves every email that holds it.
   */
  const removeInvoice = (id: string) => {
    if (!s || !current) return;
    if (removed.includes(id)) applyOut(id, removed, without(backIn, id, current.key), current.key);
    else applyOut(id, [...removed, id], without(backIn, id));
  };
  /** ↺ All emails: the invoice is back in every email that holds it. */
  const putBackAll = (id: string) => s && applyOut(id, removed.filter((x) => x !== id), without(backIn, id));
  /** ↺ This email: back in the email in view only; the other emails still leave it out. */
  const putBackHere = (id: string) => s && current && applyOut(id, removed, { ...backIn, [current.key]: [...(backIn[current.key] ?? []), id] }, current.key);
  const nameOfKey = (k: string) => (k === LEADERS ? 'Leaders' : drafts[k]?.to[0] ? firstName(drafts[k].to[0]) : k);
  /** The Removed panel of the email in view: every removed invoice and the emails it is out of. */
  const removedItems = (d: Draft): RemovedItem[] =>
    removed.map((id) => {
      const r = s?.rows.find((x) => x.id === id);
      const holders = keys.filter((k) => drafts[k] && draftRows(drafts[k]).some((x) => x.id === id));
      return {
        id,
        label: r ? `${r.clientName} ${r.invoiceNo ?? ''}`.trim() : 'An invoice',
        amountInr: r?.amountInr ?? 0,
        outOf: holders.filter((k) => outOf(k).includes(id)).map(nameOfKey),
        holders: holders.length,
        inThis: draftRows(d).some((x) => x.id === id),
        backHere: (backIn[d.key] ?? []).includes(id),
      };
    });
  /** The leaders' To: a person taken out leaves the send; a person added joins this email. */
  const changeGroup = (next: EmailRecipient[]) => {
    const partners = next.filter((r) => partnerEmails.has(lower(r.email)));
    if (partners.length) toastError('A client partner cannot be on the leaders’ email', 'They would see invoices that are not theirs. They get their own email.');
    const list = next.filter((r) => !partnerEmails.has(lower(r.email)));
    const keep = new Set(list.map((r) => lower(r.email)));
    const dropped = (current?.to ?? []).filter((r) => !keep.has(lower(r.email))).map((r) => lower(r.email));
    setJoined(list.filter((r) => !isLeader(r.email)).map((r) => lower(r.email)));
    setPeople((prev) => {
      const left = prev.filter((r) => !dropped.includes(lower(r.email)));
      const seen = new Set(left.map((r) => lower(r.email)));
      return [...left, ...list.filter((r) => !seen.has(lower(r.email)))];
    });
  };
  const current = active && drafts[active] ? drafts[active] : keys.length ? drafts[keys[0]] : null;

  // New deposits rows go straight into the leaders' email, in place, keeping what was typed in it.
  const depositsKey = JSON.stringify(depositsNow);
  useEffect(() => {
    if (collections) return;
    const live = current?.key === LEADERS && body.current ? body.current.innerHTML : null;
    const section = depositsSectionHtml(depositsNow, true);
    setDrafts((d) => (d[LEADERS] ? { ...d, [LEADERS]: { ...d[LEADERS], html: withDepositsSection(live ?? d[LEADERS].html, section) } } : d));
    // Only a change of the rows rebuilds the section; the other values are read as they are now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depositsKey]);

  /** The body being edited lives in the editor; it is kept on its draft before switching or sending. */
  const keepBody = () => {
    const el = body.current;
    if (!el || !current) return;
    const html = el.innerHTML;
    setDrafts((d) => (d[current.key] ? { ...d, [current.key]: { ...d[current.key], html } } : d));
  };
  const patch = (key: string, p: Partial<Draft>) => setDrafts((d) => (d[key] ? { ...d, [key]: { ...d[key], ...p } } : d));
  const addPeople = (list: EmailRecipient[]) =>
    setPeople((prev) => {
      const seen = new Set(prev.map((r) => r.email.toLowerCase()));
      return [...prev, ...list.filter((r) => !seen.has(r.email.toLowerCase()) && (seen.add(r.email.toLowerCase()), true))];
    });

  const contacts = s?.contacts ?? [];
  const connected = outlook.data?.connected;
  const notPublished = summary.error && 'code' in summary.error && summary.error.code === 'not_published';
  // A partner with no open invoices gets nothing; every other card is sent.
  const sendable = keys
    .map((k) => drafts[k])
    .filter((d) => (collections ? d.kind === 'full' || (reportFor(d.partnerId)?.rows.length ?? 0) > 0 : keptIds(d).length > 0 || (d.kind === 'full' && !outOf(d.key).length && !s?.picked)));
  const ccLeak = sendable.some((d) => d.cc.some((c) => partnerEmails.has(c.email.toLowerCase())));

  const submit = () => {
    keepSign(sign);
    const html = body.current?.innerHTML;
    const final = sendable.map((d) => (current && d.key === current.key && html !== undefined ? { ...d, html } : d));
    send.mutate(
      {
        emails: final.map((d) => ({ kind: d.kind, partnerId: d.partnerId, to: d.to, cc: d.cc, subject: d.subject, html: d.html, invoiceIds: collections ? undefined : keptIds(d) })),
        report: collections ? 'collections' : 'summary',
        ...(collections ? {} : { withDeposits: depositsNow !== null }),
      },
      {
        onSuccess: (r) => {
          const who = `${r.emails} email${r.emails === 1 ? '' : 's'} from ${r.from}.`;
          const toastId = `rcv-send-${r.sendId}`;
          toastLoading('Sending…', who, { id: toastId });
          onClose();
          void summarySendOutcome(data.sheet.id, r.sendId).then((o) => {
            if (o.status === 'sent') toastSuccess('Emails sent', who, { id: toastId });
            else if (o.status === 'failed') toastError('Not sent', o.error ?? undefined, { id: toastId });
            else toastInfo('Still sending', 'Check Sent Items in Outlook in a minute.', { id: toastId });
          });
        },
        onError: (e) => toastError('Not sent', e instanceof Error ? e.message : undefined),
      },
    );
  };

  const activePartners = (s?.partnerDrafts ?? []).filter(partnerHasMail).map((p) => ({ name: p.name, email: p.email }));
  const lastTo = s?.lists.find((l) => l.key === 'last')?.to ?? [];

  /** Removes one person and their card; the card in view moves to the first one left. */
  const removePerson = (key: string) => {
    if (current && current.key !== key) keepBody();
    const gone = key === LEADERS ? new Set((drafts[LEADERS]?.to ?? []).map((r) => lower(r.email))) : new Set([key]);
    if (key === LEADERS) setJoined([]);
    setPeople((prev) => prev.filter((r) => !gone.has(lower(r.email))));
    if (active === key) setActive(null);
  };
  const pick = (key: string) => {
    if (current?.key === key) return;
    keepBody();
    setActive(key);
  };
  /** Up and down arrows move between the people in the list, as in any tab list. */
  const onListKey = (e: KeyboardEvent, key: string) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const i = keys.indexOf(key);
    const next = keys[(i + (e.key === 'ArrowDown' ? 1 : keys.length - 1)) % keys.length];
    if (!next) return;
    pick(next);
    document.getElementById(`rcv-tab-${next}`)?.focus();
  };

  const leakCard = sendable.find((d) => d.cc.some((c) => partnerEmails.has(c.email.toLowerCase())));
  const noSubject = sendable.find((d) => !d.subject.trim());
  // Why Send is off, in screen order; each reason moves to the place it is fixed. Outlook only
  // counts once its status has loaded, so the line does not flash while it loads.
  const blocker = firstBlocker([
    { when: outlook.data && !connected, reason: 'Connect Outlook first', to: OUTLOOK_CONNECT_HREF },
    { when: s && !keys.length, reason: 'Add who gets the email', to: 'rcv-add-people' },
    { when: s && keys.length && !sendable.length, reason: 'No invoices left to send' },
    { when: depositsBlocked, reason: 'Untick deposits or remove non-leaders', to: () => openCardAt(LEADERS, 'rcv-with-deposits') },
    { when: ccLeak && leakCard, reason: 'Take partners out of Cc', to: leakCard ? () => openCardAt(leakCard.key, 'rcv-rcpt-cc') : undefined },
    { when: noSubject, reason: 'Add a subject', to: noSubject ? () => openCardAt(noSubject.key, 'rcv-subject') : undefined },
  ]);

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={collections ? `Send the collections report · ${collections.periodLabel}` : invoiceIds?.length ? `Send email · ${invoiceIds.length} picked invoice${invoiceIds.length === 1 ? '' : 's'}` : 'Send email'}
      sub={s ? `The sheet as it is now${s.lastSentAt ? ` · ${s.lastSendStatus === 'failed' ? 'last send failed' : s.lastSendStatus === 'sending' ? 'sending since' : 'last sent'} ${stamp(s.lastSentAt)}` : ''}` : undefined}
      size="xl"
      // Nearly the full screen (owner, 19 Nov 2026), so the email preview shows its whole table.
      className="max-w-[min(1560px,96vw)]"
      flush
      footer={
        <>
          <SubmitBlockNote id="rcv-send-why" blocker={blocker} className="mr-auto" />
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={Boolean(blocker) || !s || !connected || !sendable.length || send.isPending} aria-describedby={blocker ? 'rcv-send-why' : undefined}>
            {send.isPending ? 'Sending…' : `Send ${sendable.length || ''} email${sendable.length === 1 ? '' : 's'}`.replace('  ', ' ')}
          </Button>
        </>
      }
    >
      {notPublished ? (
        <p className="p-3 text-[13px] text-ink-muted">Click Update once first to set the sheet up for email.</p>
      ) : summary.isLoading ? (
        <p className="p-3 text-[13px] text-ink-muted">Preparing the email…</p>
      ) : summary.error ? (
        <p className="p-3 text-[13px] text-danger">{summary.error.message}</p>
      ) : s ? (
        <div className="text-[13px]">
          {outlook.data && !connected ? (
            <div className="flex flex-wrap items-center gap-2 border-b border-line-soft bg-info-soft px-3 py-1 text-[12.5px] text-info">
              <span className="min-w-0 flex-1">The email sends from your own Outlook. Connect it once.</span>
              <a href={OUTLOOK_CONNECT_HREF} className="font-medium underline underline-offset-2 hover:no-underline">
                Connect Outlook
              </a>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5 border-b border-line-soft px-3 py-1.5 text-[12.5px] text-ink-muted">
            <span className="min-w-0 truncate">
              From <b className="font-medium text-ink">{connected ? outlook.data?.msEmail : 'your Outlook'}</b>
            </span>
            <span className="mr-auto">
              <SignNameField id="rcv-sign-name" value={sign} onChange={changeSign} />
            </span>
            <span className="text-[12px]">Add</span>
            <Button size="sm" variant="secondary" className="h-7 px-2 text-[12.5px]" disabled={!activePartners.length} onClick={() => addPeople(activePartners)}>
              All partners
            </Button>
            <Button size="sm" variant="secondary" className="h-7 px-2 text-[12.5px]" disabled={!s.leaders.length} onClick={() => addPeople(s.leaders)}>
              All leaders
            </Button>
            {lastTo.length ? (
              <Button size="sm" variant="quiet" className="h-7 px-2 text-[12.5px]" onClick={() => addPeople(lastTo)}>
                Same as last time
              </Button>
            ) : null}
          </div>

          <div className="grid md:grid-cols-[240px_minmax(0,1fr)]">
            {/* The left pane: everyone picked, one email each. On a phone it sits on top and folds away. */}
            <div className="flex min-w-0 flex-col border-b border-line-soft md:border-b-0 md:border-r">
              <button
                type="button"
                className="flex items-center justify-between px-3 py-1.5 text-[12.5px] font-medium text-ink-2 md:hidden"
                aria-expanded={listOpen}
                aria-controls="rcv-people"
                onClick={() => setListOpen((o) => !o)}
              >
                <span>
                  {keys.length} {keys.length === 1 ? 'person' : 'people'}
                </span>
                <ChevronDown className={cn('h-4 w-4 transition-transform', listOpen && 'rotate-180')} aria-hidden />
              </button>
              <div id="rcv-people" className={cn('flex min-h-0 flex-col', !listOpen && 'max-md:hidden')}>
                {keys.length ? (
                  <div role="tablist" aria-label="Emails" aria-orientation="vertical" className="max-h-[30vh] overflow-y-auto p-1.5 md:max-h-[52vh]">
                    {keys.map((k) => {
                      const d = drafts[k];
                      const on = current?.key === k;
                      const n = collections ? (reportFor(d.partnerId)?.rows.length ?? 0) : keptIds(d).length;
                      const out = collections ? 0 : draftRows(d).length - n;
                      const outNote = out ? ` · ${out} out` : '';
                      const warn = hitInvoices(d);
                      const empty = !sendable.includes(d);
                      const label = warn
                        ? `⚠ ${warn} already sent`
                        : empty
                          ? 'nothing to send'
                          : d.kind === 'partner'
                            ? `partner · ${n} invoice${n === 1 ? '' : 's'}${outNote}`
                            : `${k === LEADERS ? `${d.to.length} in To` : 'everyone'} · ${n} invoice${n === 1 ? '' : 's'}${outNote}`;
                      const who = k === LEADERS ? `Leaders: ${d.to.map((r) => firstName(r)).join(', ')}` : d.to[0].name || d.to[0].email;
                      return (
                        <div key={k} className={cn('group flex items-center rounded-md', on ? 'bg-brand-soft' : 'hover:bg-hover', empty && 'opacity-60')}>
                          <button
                            id={`rcv-tab-${k}`}
                            type="button"
                            role="tab"
                            aria-selected={on}
                            aria-controls="rcv-card"
                            tabIndex={on ? 0 : -1}
                            title={d.to.map((r) => r.email).join(', ')}
                            onClick={() => pick(k)}
                            onKeyDown={(e) => onListKey(e, k)}
                            className={cn('flex min-w-0 flex-1 items-baseline gap-2 rounded-md border-l-2 px-2 py-1 text-left', on ? 'border-brand' : 'border-transparent')}
                          >
                            <span className={cn('truncate text-[13px] text-ink', on && 'font-medium')}>{who}</span>
                            <span className="ml-auto flex-none text-[11.5px] text-ink-muted">{label}</span>
                          </button>
                          <button
                            type="button"
                            className="mr-1 grid h-5 w-5 flex-none place-items-center rounded text-ink-muted hover:bg-line hover:text-ink"
                            aria-label={`Remove ${who}`}
                            onClick={() => removePerson(k)}
                          >
                            <X className="h-3 w-3" aria-hidden />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="px-3 py-2 text-[12.5px] text-ink-muted">Partners get their own email; leaders share one.</p>
                )}
                <div id="rcv-add-people" className="border-t border-line-soft px-2 [&>div]:border-b-0">
                  <RecipientRow field="to" label="Add" people={[]} contacts={contacts} onChange={addPeople} />
                </div>
              </div>
            </div>

            {/* The right pane: the card in view, with its own Cc, subject and editable body. */}
            {current ? (
              <div key={current.key} id="rcv-card" role="tabpanel" aria-labelledby={`rcv-tab-${current.key}`} className="grid min-w-0 content-start gap-1.5 p-3">
                {current.key === LEADERS ? (
                  <>
                    <RecipientRow field="to" label="To" people={current.to} contacts={contacts.filter((c) => !partnerEmails.has(lower(c.email)))} onChange={changeGroup} />
                    <p className="text-[12px] text-ink-muted">One email to every leader · the whole sheet. Each leader sees who else got it.</p>
                    {!collections && s.deposits ? (
                      <div className="flex items-center gap-2">
                        <Checkbox id="rcv-with-deposits" checked={withDeposits} onCheckedChange={(v) => setWithDeposits(v === true)} />
                        <label htmlFor="rcv-with-deposits" className="text-[12.5px] text-ink">
                          {`Security deposits in this email · ${s.deposits.rows.length} row${s.deposits.rows.length === 1 ? '' : 's'} from the Sheet tab, leaders only`}
                        </label>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="truncate text-[12.5px] text-ink-muted" title={current.to[0].email}>
                    <span className="inline-block w-9">To</span>
                    <b className="font-medium text-ink">{current.to[0].name ? `${current.to[0].name} <${current.to[0].email}>` : current.to[0].email}</b>
                    {current.kind === 'partner' ? ' · only this partner’s clients' : ' · the whole sheet'}
                  </div>
                )}
                <RecipientRow field="cc" label="Cc" people={current.cc} contacts={contacts.filter((c) => !partnerEmails.has(c.email.toLowerCase()))} onChange={(cc) => patch(current.key, { cc })} />
                {current.cc.some((c) => partnerEmails.has(c.email.toLowerCase())) ? (
                  <p role="alert" className="text-[12.5px] text-danger">
                    Partners cannot be in Cc.
                  </p>
                ) : null}
                <div className="flex items-center gap-2">
                  <label htmlFor="rcv-subject" className="flex-none text-[12px] text-ink-muted">
                    Subject
                  </label>
                  <Input id="rcv-subject" className="h-8 px-2 py-1 text-[13px]" value={current.subject} maxLength={200} onChange={(e) => patch(current.key, { subject: e.target.value })} />
                </div>
                {collections ? (
                  <p className="text-[12.5px] text-ink-muted">
                    {current.kind === 'partner'
                      ? 'The collections report with only this partner’s invoices, for the filters on the Collections tab.'
                      : 'The collections report for the filters on the Collections tab.'}
                  </p>
                ) : (
                  <InvoicesInEmail
                    everyEmail
                    rows={draftRows(current)}
                    removed={outOf(current.key)}
                    hits={hitsOf(current)}
                    onToggle={putBackAll}
                    panel={{ items: removedItems(current), onAll: putBackAll, onHere: putBackHere }}
                  />
                )}
                {hitsOf(current).length ? (
                  <p role="alert" className="text-[12.5px] text-warning">
                    {`${hitInvoices(current)} received invoice${hitInvoices(current) === 1 ? ' was' : 's were'} already sent to ${current.key === LEADERS ? 'these leaders' : 'this person'}. You can still send; ✕ on a row takes it out.`}
                  </p>
                ) : null}
                <RemovableRows
                  onRemove={removeInvoice}
                  hitIds={hitsOf(current).map((h) => h.invoiceId)}
                  labelOf={(id) => {
                    const r = draftRows(current).find((x) => x.id === id);
                    return r ? `${r.clientName} ${r.invoiceNo ?? ''}`.trim() : 'the invoice';
                  }}
                >
                  <div
                    ref={body}
                    role="textbox"
                    aria-multiline="true"
                    aria-label={`Email to ${current.to.map((r) => r.name || r.email).join(', ')}`}
                    contentEditable
                    suppressContentEditableWarning
                    onBlur={keepBody}
                    className="max-h-[56vh] min-h-[340px] overflow-auto rounded-md border border-line-strong bg-surface-raised p-3 pr-10 text-[13px] text-ink outline-none [&_p]:my-1.5 [&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-6 focus:border-brand focus:ring-4 focus:ring-focus-ring/25"
                    dangerouslySetInnerHTML={{ __html: current.html }}
                  />
                </RemovableRows>
              </div>
            ) : (
              <p className="p-3 text-[12.5px] text-ink-muted">Partners get only their invoices; leaders get the sheet.</p>
            )}
          </div>
          {depositsBlocked ? (
            <p role="alert" className="border-t border-line-soft px-3 py-2 text-[12.5px] text-danger">
              {`The security deposits go to leaders only. Take ${depositsOutsiders.map((r) => r.name || r.email).join(', ')} out of the leaders’ email, or untick “Security deposits” on that email.`}
            </p>
          ) : null}
          {collections ? null : !leadersCard && savedDeposits ? (
            <p className="border-t border-line-soft px-3 py-2 text-[12.5px] text-warning">Deposits go to leaders only. Add All leaders.</p>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
