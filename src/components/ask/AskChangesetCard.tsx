'use client';

import { useId, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { decideChangeset, editChangesetRow, fetchChangeset, skipChangesetRow, startFill, undoChangeset, updateFinishedChangesetRow } from '@/hooks/ask/ask-api';
import type { ChangesetRowView, ChangesetView } from '@/lib/ask/changeset/view-types';
import { ChangesetGroup } from './changeset/ChangesetGroup';
import { ChangesetRow, heldOnlyByOrder } from './changeset/ChangesetRow';
import { useAskOptional } from './ask-context';
import { FillModeChip } from './fill/FillModeChip';
import { dispatchFillStart, serverFillMode, useFillMode } from './fill/fill-mode';
import { cn } from '@/lib/utils';

/**
 * The review card: step, field, old value, new value, source and check result on every row, with
 * Accept or Edit. Nothing is saved until "Save accepted". The server checks everything again at that
 * click and answers with the card as it now stands, so this component only ever shows masked values.
 *
 * A card with rows for more than one destination (a dropped folder, say) shows each destination as a
 * section that folds, with its counts and its own "Accept all clear". A card of more than
 * `FOLD_ABOVE` rows starts with every section folded.
 *
 * "Accept all" (top and bottom) accepts every row the person may accept, rows that need a look
 * included (each keeps the value the card proposes), and saves them through the same decide call as
 * "Save accepted" (so the server checks every rule again and Undo still works). On a batch card that
 * still holds checklist rows the step order keeps back, it then starts the same on-screen fill as
 * Fill now. Rows it cannot accept stay on the card, and one line says how many were accepted and why
 * the rest were left. A fill saves drafts only; it never submits.
 *
 * A fill card (one client's checklist values, rows with a step) is simpler (owner, 4 Dec 2026): a
 * summary line, the values folded under "See values", one switch (Check each page or Fill all), and
 * one primary Fill now with a quiet Discard. Fill now never saves a value straight to the database: it
 * starts the live player, which opens each step in order and types every value on the page in front
 * of the person. Once the fill has run, a done line counts what was filled and Undo all puts it back.
 *
 * A batch card across many clients (`byClient`, from the agent) is the same card with its sections
 * set to the clients, folded until "Review each" opens them. It has one primary "Accept all" at the
 * top, the rows it would leave are named under it, and once rows are saved a done line links to each
 * client the card created.
 */

const FOLD_ABOVE = 20;
/** Row statuses still to save; matches OPEN_ROW in src/lib/ask/changeset/apply.ts (server-only). */
const OPEN_ROWS: ReadonlySet<string> = new Set(['proposed', 'edited', 'accepted', 'held', 'failed']);

/** A row the step order holds back: Fill now puts it in once the steps before it are done. */
const heldByStepOrder = (row: ChangesetRowView) => OPEN_ROWS.has(row.status) && row.checks.some((check) => check.rule === 'gate' && !check.ok);

/** Does the card still hold rows for Fill now? */
const fillWaiting = (view: ChangesetView) =>
  (view.status === 'proposed' || view.status === 'partly_applied') && view.rows.some(heldByStepOrder);

/** "Accepted 38 · filling · 3 left for review (held by a rule, needs a manager)". */
function acceptAllLine(accepted: number, filling: boolean, left: ChangesetRowView[]): string {
  const parts = [`Accepted ${accepted}`, filling ? 'filling' : 'saved'];
  if (left.length > 0) {
    const reasons = [...new Set(left.map((row) => row.heldReason ?? row.error ?? (row.canDecide ? 'needs a look' : 'not yours to accept')))];
    parts.push(`${left.length} left for review (${reasons.join(', ')})`);
  }
  return parts.join(' · ');
}

export function AskChangesetCard({ changesetId }: { changesetId: string }) {
  const queryClient = useQueryClient();
  const ask = useAskOptional();
  const queryKey = ['ask', 'changeset', changesetId];
  // A decided card that an agent run paused on: the panel polls that run again for its closing answer.
  const resumeAgent = (view: ChangesetView) => {
    if (view.agentRunId) ask?.resumeRun(view.agentRunId);
  };
  const { data: card, error: loadError } = useQuery({ queryKey, queryFn: () => fetchChangeset(changesetId), retry: false });
  const [accepted, setAccepted] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [folded, setFolded] = useState<Readonly<Record<string, boolean>>>({});

  const change = useMutation({
    mutationFn: (run: () => Promise<ChangesetView>) => run(),
    onSuccess: (view) => {
      queryClient.setQueryData(queryKey, view);
      setEditing(null);
      resumeAgent(view);
    },
  });
  const [fillMode] = useFillMode();
  const [valuesOpen, setValuesOpen] = useState(false);
  const valuesId = useId();
  const saveWhyId = useId();
  // Fill now: the card's other rows (files, vault entries) are saved as before, then the live player
  // opens each step in order and types every checklist value, held rows included. "Check each page"
  // waits on the person at every page; "Fill all" saves each typed page itself. Both run in the
  // browser, so nothing is filled out of sight.
  const fill = useMutation({
    mutationFn: async ({ otherIds, contentHash }: { otherIds: string[]; contentHash: string }) => {
      if (otherIds.length > 0) {
        const view = await decideChangeset(changesetId, { contentHash, accept: otherIds });
        queryClient.setQueryData(queryKey, view);
      }
      return startFill({ changesetId, mode: serverFillMode(fillMode), chip: fillMode, everything: true });
    },
    onSuccess: (started) =>
      dispatchFillStart({ runId: started.runId, mode: started.mode, autoAccept: started.mode === 'manual' && fillMode === 'auto' }),
  });

  // "Accept all" on a batch card: save every pickable row, then start the fill the step order still holds.
  const [acceptAllNote, setAcceptAllNote] = useState<string | null>(null);
  const acceptAll = useMutation({
    mutationFn: async ({ ids, contentHash }: { ids: string[]; contentHash: string }) => {
      const view = await decideChangeset(changesetId, { contentHash, accept: ids });
      queryClient.setQueryData(queryKey, view);
      resumeAgent(view);
      setAccepted(new Set());
      setEditing(null);
      const filling = fillWaiting(view);
      if (filling) {
        const started = await startFill({ changesetId, mode: serverFillMode(fillMode), chip: fillMode });
        dispatchFillStart({ runId: started.runId, mode: started.mode, autoAccept: started.mode === 'manual' && fillMode === 'auto' });
      }
      const left = view.rows.filter((row) => OPEN_ROWS.has(row.status) && !heldByStepOrder(row));
      return acceptAllLine(ids.length, filling, left);
    },
    onSuccess: (line) => setAcceptAllNote(line),
  });

  if (loadError) return <p className="rounded-md bg-surface-sunken px-3 py-2 text-[13px] text-ink-muted">This card is not available.</p>;
  if (!card) return null;

  const open = card.status === 'proposed' || card.status === 'partly_applied';
  const canPick = (row: ChangesetRowView) => open && row.canDecide && row.canAccept && !row.heldReason;
  const chosen = card.rows.filter((row) => accepted.has(row.id) && canPick(row));
  // Why Save accepted is off. The rows to tick are spread over the card, so there is no one place to go.
  const saveBlocker = firstBlocker([{ when: chosen.length === 0, reason: 'Accept at least one row' }]);
  const isClear = (row: ChangesetRowView) => canPick(row) && !row.needsLook;
  const easy = card.rows.filter(isClear);
  const heldByOrder = fillWaiting(card);
  const pickable = card.rows.filter(canPick);
  const working = acceptAll.isPending || change.isPending || fill.isPending;
  const batch = card.byClient === true;
  // Only checklist rows (a row with a step) are filled into the app; any other card just saves.
  const fills = card.rows.some((row) => row.stepId);
  const acceptAllButton =
    pickable.length > 0 ? (
      <Button
        type="button"
        size="sm"
        disabled={working}
        onClick={() => acceptAll.mutate({ ids: pickable.map((row) => row.id), contentHash: card.contentHash })}
        title="Accept and save every row you may accept"
      >
        {acceptAll.isPending ? 'Accepting…' : `Accept all (${pickable.length})`}
      </Button>
    ) : null;
  const acceptAllStatus = acceptAllNote ? (
    <p role="status" className="w-full text-[12px] text-ink-muted">
      {acceptAllNote}
    </p>
  ) : null;
  const acceptMore = (ids: string[]) => setAccepted((now) => new Set([...now, ...ids]));
  const byId = new Map(card.rows.map((row) => [row.id, row]));
  // An older server may send no groups; the whole card is then one plain list.
  const groups = card.groups?.length ? card.groups : [{ key: 'all', title: card.title, kind: 'values' as const, rowIds: card.rows.map((row) => row.id), counts: { ready: 0, held: 0, applied: 0 } }];
  const sectioned = groups.length > 1 || card.rows.length > FOLD_ABOVE;
  const foldedByDefault = batch || card.rows.length > FOLD_ABOVE;
  // On a batch card, the open rows "Accept all" leaves for a person to look at, by client.
  const flagged = batch && open ? card.rows.filter((row) => OPEN_ROWS.has(row.status) && row.status !== 'accepted' && !canPick(row)) : [];
  // The clients this card created or changed, once saved.
  const links = card.rows.flatMap((row) => (row.status === 'applied' && row.link ? [row.link] : []));
  const toggle = (id: string) =>
    setAccepted((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const renderRow = (row: ChangesetRowView, fillCard = false) => (
    <ChangesetRow
      key={row.id}
      row={row}
      open={open}
      fillCard={fillCard}
      pickable={!fillCard && canPick(row)}
      accepted={accepted.has(row.id) && canPick(row)}
      editing={editing === row.id}
      pending={change.isPending}
      onToggle={() => toggle(row.id)}
      onEdit={() => setEditing(row.id)}
      onCancelEdit={() => setEditing(null)}
      onSaveEdit={(value) => change.mutate(() => editChangesetRow(card.id, row.id, value))}
      onRemove={() => change.mutate(() => skipChangesetRow(card.id, row.id))}
      onUpdateFinished={() => change.mutate(() => updateFinishedChangesetRow(card.id, row.id))}
    />
  );

  if (fills && !batch) {
    const fillRows = card.rows.filter((row) => row.stepId && row.status !== 'undone');
    const files = new Set(fillRows.flatMap((row) => (row.sourceFile ? [row.sourceFile] : [])));
    const applied = fillRows.filter((row) => row.status === 'applied');
    const stepsFilled = new Set(applied.map((row) => row.stepId)).size;
    const openFill = open && fillRows.some((row) => OPEN_ROWS.has(row.status) && row.canDecide);
    // The values a finished fill could not put in, each with its reason.
    const notFilled = applied.length > 0 ? fillRows.filter((row) => row.status === 'skipped' || row.status === 'failed' || (OPEN_ROWS.has(row.status) && row.heldReason && !heldOnlyByOrder(row))) : [];
    const otherIds = card.rows.filter((row) => !row.stepId && canPick(row)).map((row) => row.id);
    const summary = `${card.companyName || card.title}: ${fillRows.length} ${fillRows.length === 1 ? 'value' : 'values'}${files.size > 0 ? ` from ${files.size} ${files.size === 1 ? 'file' : 'files'}` : ''}`;
    const fillRowIds = new Set(fillRows.map((row) => row.id));
    const others = card.rows.filter((row) => !fillRowIds.has(row.id));
    return (
      <section aria-label={card.title} data-testid="ask-fill-card" className="rounded-md border border-line bg-surface-raised">
        <header className="px-3 py-2">
          <p className="text-[13px] font-semibold text-ink">{summary}</p>
          {applied.length > 0 ? (
            <div data-testid="changeset-done" className="mt-1 space-y-0.5 text-[12px] text-ink">
              <p>{`Filled ${applied.length} ${applied.length === 1 ? 'field' : 'fields'} on ${stepsFilled} ${stepsFilled === 1 ? 'step' : 'steps'}.`}</p>
              {notFilled.length > 0 ? (
                <ul className="space-y-0.5 text-ink-muted">
                  {notFilled.map((row) => (
                    <li key={row.id} className="break-words">
                      {`${row.label}: ${row.error ?? row.heldReason ?? 'no field for it on the page'}`}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          {card.status === 'rejected' ? <p className="mt-1 text-[12px] text-ink-muted">Discarded. Nothing was saved.</p> : null}
          {card.status === 'expired' ? <p className="mt-1 text-[12px] text-ink-muted">This card expired. Please ask again.</p> : null}
        </header>
        <div className="border-t border-line">
          <button
            type="button"
            aria-expanded={valuesOpen}
            aria-controls={valuesId}
            onClick={() => setValuesOpen((now) => !now)}
            className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-[12.5px] text-ink-muted hover:text-ink"
          >
            <ChevronRight aria-hidden className={cn('h-4 w-4 shrink-0 transition-transform', valuesOpen && 'rotate-90')} />
            See values
          </button>
          {valuesOpen ? (
            <ul id={valuesId} className="divide-y divide-line border-t border-line">
              {fillRows.map((row) => renderRow(row, true))}
              {others.map((row) => renderRow(row, true))}
            </ul>
          ) : null}
        </div>
        <footer className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2">
          {openFill ? (
            <>
              <Button type="button" size="sm" disabled={working} onClick={() => fill.mutate({ otherIds, contentHash: card.contentHash })}>
                {fill.isPending ? 'Starting…' : 'Fill now'}
              </Button>
              <FillModeChip />
              <Button type="button" size="sm" variant="quiet" className="ml-auto" disabled={working} onClick={() => change.mutate(() => decideChangeset(card.id, { reject: true }))}>
                Discard
              </Button>
            </>
          ) : null}
          {card.canUndo ? (
            <Button type="button" size="sm" variant="outline" disabled={change.isPending} onClick={() => change.mutate(() => undoChangeset(card.id))}>
              Undo all
            </Button>
          ) : null}
          {fill.error || change.error ? (
            <p role="alert" className="w-full text-[12px] text-danger">
              {((fill.error ?? change.error) as Error).message}
            </p>
          ) : null}
        </footer>
      </section>
    );
  }

  return (
    <section aria-label={card.title} className="rounded-md border border-line bg-surface-raised">
      <header className="border-b border-line px-3 py-2">
        <p className="text-[13px] font-semibold text-ink">{card.title}</p>
        {card.tier === 'T3' ? (
          <p className="mt-0.5 text-[12px] text-ink-muted" data-testid="changeset-recipients">
            {card.recipients.length > 0
              ? `Goes to ${card.recipients.map((r) => (r.email ? `${r.name} <${r.email}>` : r.name)).join(', ')} once you accept.`
              : 'Nobody is set up to receive this yet.'}
          </p>
        ) : null}
        {batch ? <p className="mt-0.5 text-[12px] text-ink-muted">{`${groups.length} clients`}</p> : null}
        {acceptAllButton || (batch && sectioned) ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {acceptAllButton}
            {batch && sectioned ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => setFolded(Object.fromEntries(groups.map((group) => [group.key, false])))}>
                Review each
              </Button>
            ) : null}
          </div>
        ) : null}
        {flagged.length > 0 ? (
          <ul data-testid="changeset-flagged" className="mt-2 space-y-0.5 text-[12px] text-ink-muted">
            {flagged.map((row) => (
              <li key={row.id} className="break-words">
                {`${row.groupTitle}: ${row.heldReason ?? row.error ?? (row.canDecide ? 'needs a look' : 'not yours to accept')}`}
              </li>
            ))}
          </ul>
        ) : null}
      </header>
      {sectioned ? (
        <div>
          {groups.map((group) => {
            const rows = group.rowIds.map((id) => byId.get(id)).filter((row): row is ChangesetRowView => Boolean(row));
            const clear = open ? rows.filter(isClear) : [];
            const isFolded = folded[group.key] ?? foldedByDefault;
            return (
              <ChangesetGroup
                key={group.key}
                group={group}
                rows={rows}
                expanded={!isFolded}
                onToggleExpanded={() => setFolded((now) => ({ ...now, [group.key]: !isFolded }))}
                clearCount={clear.length}
                onAcceptClear={() => acceptMore(clear.map((row) => row.id))}
                renderRow={renderRow}
              />
            );
          })}
        </div>
      ) : (
        <ul className="divide-y divide-line">{groups.flatMap((group) => group.rowIds).map((id) => byId.get(id)).filter((row): row is ChangesetRowView => Boolean(row)).map((row) => renderRow(row))}</ul>
      )}
      {/* How the fill runs, shown only while this card holds values to fill. */}
      {(open && fills) || heldByOrder ? (
        <div className="border-t border-line px-3 py-1.5">
          <FillModeChip />
        </div>
      ) : null}
      <footer className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2">
        {batch ? null : acceptAllButton}
        {open && easy.length > 1 ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => acceptMore(easy.map((row) => row.id))}>
            Accept all clear rows
          </Button>
        ) : null}
        {open && card.rows.some((row) => row.canDecide) ? (
          <>
            <Button
              type="button"
              size="sm"
              variant={batch ? 'outline' : 'default'}
              disabled={Boolean(saveBlocker) || change.isPending}
              aria-describedby={saveBlocker ? saveWhyId : undefined}
              onClick={() => change.mutate(() => decideChangeset(card.id, { contentHash: card.contentHash, accept: chosen.map((row) => row.id) }))}
            >
              Save accepted{chosen.length > 0 ? ` (${chosen.length})` : ''}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={change.isPending} onClick={() => change.mutate(() => decideChangeset(card.id, { reject: true }))}>
              Discard
            </Button>
            <SubmitBlockNote id={saveWhyId} blocker={saveBlocker} />
          </>
        ) : null}
        {heldByOrder ? (
          <Button type="button" size="sm" variant="outline" disabled={fill.isPending || change.isPending} onClick={() => fill.mutate({ otherIds: [], contentHash: card.contentHash })} title="Type these values step by step, in checklist order">
            {fill.isPending ? 'Starting…' : 'Fill now'}
          </Button>
        ) : null}
        {card.canUndo ? (
          <Button type="button" size="sm" variant="outline" disabled={change.isPending} onClick={() => change.mutate(() => undoChangeset(card.id))}>
            Undo
          </Button>
        ) : null}
        {card.status === 'rejected' ? <p className="text-[12px] text-ink-muted">Discarded. Nothing was saved.</p> : null}
        {card.status === 'expired' ? <p className="text-[12px] text-ink-muted">This card expired. Please send the details again.</p> : null}
        {acceptAllStatus}
        {links.length > 0 ? (
          <p data-testid="changeset-done" className="w-full break-words text-[12px] text-ink">
            Done:{' '}
            {links.map((link, index) => (
              <span key={link.href}>
                {index > 0 ? ', ' : null}
                <Link href={link.href} className="font-medium text-brand-text underline-offset-2 hover:underline">
                  {link.label}
                </Link>
              </span>
            ))}
          </p>
        ) : null}
        {acceptAll.error ? (
          <p role="alert" className="w-full text-[12px] text-danger">
            {(acceptAll.error as Error).message}
          </p>
        ) : null}
        {fill.error ? (
          <p role="alert" className="w-full text-[12px] text-danger">
            {(fill.error as Error).message}
          </p>
        ) : null}
        {change.error ? (
          <p role="alert" className="w-full text-[12px] text-danger">
            {(change.error as Error).message}
          </p>
        ) : null}
      </footer>
    </section>
  );
}
