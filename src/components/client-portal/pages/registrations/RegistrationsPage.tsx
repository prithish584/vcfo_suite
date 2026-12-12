'use client';

/**
 * Registrations (client portal): one status card per registration, in the client status words of
 * `src/lib/registrations/client-status.ts` (the same words as the home card and the record).
 *
 * - The cards that need the client come first and always show: the one thing to do and its button.
 * - The rest sit in groups by status (In progress, Filed, Approved, Not started, Not needed). Groups
 *   start closed, and which ones are open is remembered in this browser (P27).
 * - Each card: the name and its status sign, a small stage tracker (Not started → Docs → Filed →
 *   Approved), the ARN or the number, and the certificate download once approved.
 * - The firm contact (the project lead) sits once, in the toolbar, and again on each card that needs
 *   the client.
 *
 * Data: the step model (`usePortalIncorporation`, the client-redacted checklist state), the numbers
 * on the credentials workbook, the registration facts (G-05) and the GST and LUT tracker values.
 * Nothing internal reaches a card: it reads only `RegItem.client` (`ClientRegistration`).
 */
import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, Mail, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SkeletonRows } from '@/components/ui/empty-state';
import { AvatarStack } from '@/components/ui/avatar-stack';
import { useRememberedState } from '@/hooks/use-remembered-state';
import { clientIncorporationStepPath } from '@/lib/projects/project-step-path';
import { fmtDM, todayIso } from '@/lib/client-portal/compliances';
import type { ClientPortalContact } from '@/lib/client-portal/types';
import { CLIENT_REG_STAGES, CLIENT_REG_WORD, isClientAction, sortClientRegistrations, type ClientRegStatus } from '@/lib/registrations/client-status';
import { cn } from '@/lib/utils';
import { CertificateButton } from '@/views/compliances/registration-renewal';
import { usePortal } from '../../PortalProvider';
import { usePortalIncorporation } from '../../hooks';
import { Empty, GoLink, HeadSearch, Island } from '../compliances/spectrum';
import { buildRegistrations, type RegItem } from './model';
import { RegChip, registrationHref, useClientRegistrationFacts, useRegCredentials, useRegTrackers } from './parts';
import '../../css/compliances-board.css';

/** The groups under the action cards, in page order. */
const GROUPS: Array<{ id: ClientRegStatus | 'not-needed'; label: string }> = [
  { id: 'in-progress', label: CLIENT_REG_WORD['in-progress'] },
  { id: 'filed', label: CLIENT_REG_WORD.filed },
  { id: 'approved', label: CLIENT_REG_WORD.approved },
  { id: 'not-started', label: CLIENT_REG_WORD['not-started'] },
  { id: 'not-needed', label: 'Not needed' },
];

const isFlagMap = (v: unknown): v is Record<string, boolean> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'boolean');

/** The firm contact: the project lead, else the manager, else the help desk. */
function firmContact(team: ClientPortalContact[] | undefined): ClientPortalContact | null {
  if (!team?.length) return null;
  return team.find((t) => t.role === 'Project Lead') ?? team.find((t) => t.role === 'Project Manager') ?? team.find((t) => t.support) ?? null;
}

export function RegistrationsList() {
  const { after, shell } = usePortal();
  const { model, loading } = usePortalIncorporation();
  const creds = useRegCredentials();
  const { facts } = useClientRegistrationFacts();
  const trackers = useRegTrackers(after);
  const items = useMemo(
    () => sortClientRegistrations(buildRegistrations(model, creds.data, facts, { beforeCoi: !after, trackers })),
    [model, creds.data, facts, after, trackers],
  );
  const [search, setSearch] = useState('');
  // P27: open groups are remembered; every group starts closed.
  const [open, setOpen] = useRememberedState<Record<string, boolean>>('portal-registrations:open', {}, isFlagMap);
  const contact = firmContact(shell?.team);
  const today = todayIso();

  const needle = search.trim().toLowerCase();
  const match = (r: RegItem) =>
    !needle || `${r.name} ${r.area} ${r.group} ${r.client.word} ${r.client.number ?? ''} ${r.client.arn ?? ''}`.toLowerCase().includes(needle);
  const shown = items.filter(match);
  const actions = shown.filter((r) => !r.notNeeded && isClientAction(r.client.status));
  const groups = GROUPS.map((g) => ({
    ...g,
    rows: shown.filter((r) => (g.id === 'not-needed' ? r.notNeeded : !r.notNeeded && r.client.status === g.id)),
  })).filter((g) => g.rows.length);

  if (loading) {
    return (
      <Frame>
        <div aria-busy="true" aria-label="Loading registrations">
          <SkeletonRows rows={5} />
        </div>
      </Frame>
    );
  }

  return (
    <Frame>
      <div className="flex min-h-[34px] flex-wrap items-center gap-3">
        {contact ? <ContactChip contact={contact} /> : null}
        {items.length ? (
          <span className="ml-auto">
            <HeadSearch value={search} onChange={setSearch} label="Search registrations" />
          </span>
        ) : null}
      </div>
      {!items.length ? (
        <Empty className="m-0 md:mx-0">No registrations</Empty>
      ) : !shown.length ? (
        <Empty
          className="m-0 md:mx-0"
          action={
            <Button size="sm" variant="secondary" onClick={() => setSearch('')}>
              Clear
            </Button>
          }
        >
          None
        </Empty>
      ) : (
        <>
          {actions.length ? (
            <CardGrid label="Needs you">
              {actions.map((r) => (
                <RegStatusCard key={r.stepId} r={r} contact={contact} today={today} />
              ))}
            </CardGrid>
          ) : null}
          {groups.map((g) => {
            const isOpen = Boolean(needle) || Boolean(open[g.id]);
            return (
              <section key={g.id} aria-label={g.label} className="grid gap-3">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen((o) => ({ ...o, [g.id]: !o[g.id] }))}
                  className="flex w-full items-center gap-2 border-b border-line-soft pb-1.5 text-left text-[12px] font-medium uppercase tracking-[.07em] text-ink-muted hover:text-ink"
                >
                  <ChevronDown size={14} strokeWidth={1.8} className={cn('transition-transform', !isOpen && '-rotate-90')} aria-hidden />
                  {g.label}
                  <span className="text-ink-faint">{g.rows.length}</span>
                </button>
                {isOpen ? (
                  <CardGrid>
                    {g.rows.map((r) => (
                      <RegStatusCard key={r.stepId} r={r} contact={contact} today={today} />
                    ))}
                  </CardGrid>
                ) : null}
              </section>
            );
          })}
        </>
      )}
    </Frame>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="cp-compliances reg-soft">
      <div className="cp-comp-root page">
        <Island className="grid gap-5">{children}</Island>
      </div>
    </div>
  );
}

function CardGrid({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
      {children}
    </ul>
  );
}

/** The firm contact as a face, a name and a mail link. */
function ContactChip({ contact, compact }: { contact: ClientPortalContact; compact?: boolean }) {
  const role = contact.role === 'Project Lead' ? 'your project lead' : contact.role === 'Project Manager' ? 'your manager' : 'SBC';
  return (
    <span className={cn('relative z-10 inline-flex min-w-0 items-center gap-2 text-[13px] text-ink-2', compact && 'text-[12.5px]')}>
      <AvatarStack size={24} people={[{ name: contact.name, src: contact.avatarUrl ?? null }]} label={`${contact.name}, ${role}`} />
      <span className="min-w-0 truncate">{contact.name}</span>
      {contact.email ? (
        <a
          href={`mailto:${contact.email}`}
          aria-label={`Email ${contact.name}`}
          title={contact.email}
          className="grid h-6 w-6 flex-none place-items-center rounded text-ink-muted hover:bg-surface-sunken hover:text-ink"
        >
          <Mail size={14} strokeWidth={1.8} aria-hidden />
        </a>
      ) : null}
    </span>
  );
}

/** Not started → Docs → Filed → Approved: dots joined by lines; the current dot is filled. */
export function StageTrack({ stage, status }: { stage: number; status: ClientRegStatus }) {
  const bad = status === 'rejected';
  const ask = status === 'query' || status === 'needs-you';
  return (
    <ol className="grid grid-cols-4" aria-label={`Stage: ${CLIENT_REG_STAGES[stage]}, ${stage + 1} of ${CLIENT_REG_STAGES.length}`}>
      {CLIENT_REG_STAGES.map((label, i) => {
        const done = i < stage || (i === stage && status === 'approved');
        const now = i === stage && status !== 'approved';
        const dot = done
          ? 'border-positive-mid bg-positive-mid'
          : now
            ? bad
              ? 'border-danger-mid bg-danger-mid'
              : ask
                ? 'border-highlight-bright bg-highlight-bright'
                : 'border-brand bg-brand'
            : 'border-line-strong bg-surface-raised';
        return (
          <li key={label} className="relative grid justify-items-center gap-1" aria-current={i === stage ? 'step' : undefined}>
            {i > 0 ? <span className={cn('absolute right-1/2 top-[5px] h-px w-full', i <= stage ? 'bg-positive-mid' : 'bg-line')} aria-hidden /> : null}
            <span className={cn('relative h-[11px] w-[11px] rounded-full border-1.5', dot)} aria-hidden />
            <span className={cn('text-[11px] leading-none', i === stage ? 'font-medium text-ink-2' : 'text-ink-faint')}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** One registration: name and sign, the stage tracker, the number line, and the client's one action. */
function RegStatusCard({ r, contact, today }: { r: RegItem; contact: ClientPortalContact | null; today: string }) {
  const { go } = usePortal();
  const c = r.client;
  const href = registrationHref(r.id);
  const action = r.notNeeded ? null : c.action;
  const dateOf = (iso: string | null) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? fmtDM(iso) : iso);
  const line =
    c.status === 'approved'
      ? [c.number ? `No. ${c.number}` : null, dateOf(c.approvedOn)].filter(Boolean).join(' · ')
      : c.arn
        ? [`ARN ${c.arn}`, c.filedOn ? `filed ${fmtDM(c.filedOn)}` : null].filter(Boolean).join(' · ')
        : c.filedOn
          ? `Filed ${fmtDM(c.filedOn)}`
          : c.replyBy
            ? `Reply by ${fmtDM(c.replyBy)}`
            : c.due && !r.notNeeded
              ? `By ${fmtDM(c.due)}`
              : '';
  const late = c.late || (c.replyBy !== null && c.replyBy < today);
  return (
    <li className="relative min-w-0">
      <article
        className={cn(
          'grid h-full min-w-0 content-start gap-3 rounded-md border-1.5 border-line bg-surface-raised p-4 hover:border-line-strong',
          r.notNeeded && 'opacity-60',
        )}
      >
        <div className="flex min-w-0 items-start gap-2">
          {/* The name opens the record; its hit area covers the card (buttons sit above it). */}
          <GoLink
            href={href}
            label={`${r.name} · ${r.notNeeded ? 'Not needed' : c.word}`}
            className="min-w-0 flex-1 truncate text-[14.5px] font-medium text-ink after:absolute after:inset-0 after:content-['']"
          >
            {r.name}
          </GoLink>
          <RegChip r={r} signOnly={!isClientAction(c.status)} className="flex-none" />
        </div>
        {r.notNeeded ? null : <StageTrack stage={c.stage} status={c.status} />}
        {line || late || c.certificate?.downloadable ? (
          <div className="flex min-h-[28px] min-w-0 items-center gap-2 text-[12.5px] text-ink-muted">
            <span className={cn('min-w-0 flex-1 truncate', (c.number || c.arn) && 'font-mono text-ink-2')} title={c.reason ?? undefined}>
              {line}
            </span>
            {late ? (
              <span className="relative z-10 inline-flex text-warning" title="Past its date" aria-label="Past its date" role="img">
                <TriangleAlert size={15} strokeWidth={1.8} aria-hidden />
              </span>
            ) : null}
            {c.certificate?.downloadable && r.facts ? (
              <span className="relative z-10">
                <CertificateButton facts={r.facts} variant="ghost" />
              </span>
            ) : null}
          </div>
        ) : null}
        {action ? (
          <div className="flex min-w-0 items-center gap-2 border-t border-line-soft pt-3">
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink" title={c.reason ?? action.label}>
              {action.label}
            </span>
            <Button
              size="sm"
              className="relative z-10"
              onClick={() => (action.target === 'step' && r.step.canOpen ? go(clientIncorporationStepPath(r.step.item)) : go(href))}
            >
              {action.verb}
            </Button>
          </div>
        ) : null}
        {action && contact ? <ContactChip contact={contact} compact /> : null}
      </article>
    </li>
  );
}
