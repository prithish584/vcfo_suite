import type { ReactNode } from 'react';
import { FieldHelpButton } from '@/components/ask/FieldHelpButton';
import { WhatsThisButton } from '@/components/ask/WhatsThisButton';
import { GLOSSARY } from '@/data/ask/glossary';
import { firstGlossaryTerm } from '@/lib/ask/glossary-match';
import type { ChecklistField } from '@/data/checklist';
import { SegmentedPicker } from '@/components/admin/SegmentedPicker';
import { RepeatGroupEditor } from '@/views/incorporation/RepeatGroupEditor';
import { addRepeatEntry, isRepeatField, removeRepeatEntry } from '@/lib/checklist/checklist-repeat';
import { countWords, formatPre1DateDisplay, parseDirectorCount } from '@/lib/checklist/checklist-pre1-validation';
import { computeMcaNameApprovalExpiryDate } from '@/lib/checklist/checklist-responses';
import { DirectorCards, Pre1DirectorsView } from './director-count-control';
import { isClientOnlyField, isLeadOnlyField } from '@/lib/incorporation/pre-inc-direct-flow';
import { FieldInfoButton } from './field-info-button';
import { getPre6DirectorNameOptions } from '@/lib/checklist/checklist-pre6-validation';
import { maxUploadSizeLabel } from '@/lib/upload-limits';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { NoirDatePicker } from '@/components/noir/NoirDatePicker';
import { cn } from '@/lib/utils';
import { UploadTile } from '@/components/ui/upload-tile';
import {
  incorpDocTargetFromDraftField,
  isIncorpDraftUrlField,
} from '@/lib/incorporation-docs/client';
import { IncorporationDraftDocLink } from '@/components/incorporation/IncorporationDraftDocLink';
import { derivedDisplayPlaceholder } from '@/views/incorporation/milestone-response-form-utils';
import { FieldUnlockControl, UploadedFilePreview } from '@/views/incorporation/MilestoneResponseFormParts';
import { fieldErrorId, isNicCodeInput } from './helpers';
import type { FieldEditActions } from './field-edits';
import type { ReadOnlyFieldRenderers } from './read-only-field';
import type { MilestoneFormCtx } from './types';
import { FieldReviewControls } from './field-review';

/** The editable control for one field, by field type (repeat groups render recursively). */
export function createEditableFieldRenderer(
  ctx: MilestoneFormCtx & FieldEditActions & Pick<ReadOnlyFieldRenderers, 'fieldShellClass' | 'renderReadOnlyField'>,
) {
  const {
    isClient,
    fields,
    item,
    engagementId,
    compactChrome,
    pre1Responses,
    draft,
    setDraft,
    uploadingField,
    setFieldErrors,
    isFieldUnlockedForAdmin,
    userEditedRef,
    autoSaveEnabled,
    clearDebounce,
    performSave,
    scheduleAutoSave,
    isPre1,
    isPre6,
    shownErrors,
    shownWarnings,
    toggleFieldUnlock,
    setField,
    handleFilePick,
    fieldShellClass,
    renderReadOnlyField,
    directFlow,
    itemState,
  } = ctx;

  /** A grid cell follows the same ownership rule as the field it edits (DR-01, DR-02). */
  const isCellReadOnly = (key: string) =>
    (isClient && directFlow && isLeadOnlyField(item.id, key)) ||
    (!isClient && directFlow && isClientOnlyField(item.id, key, itemState));

  const renderEditableField = (
    field: ChecklistField,
    options?: { showUnlock?: boolean; inDirectorCard?: boolean },
  ): ReactNode => {
    // CD-02: a director's fields render inside that director's card, not in the section's list.
    if (item.id === 'pre-1' && /^director\d/.test(field.id) && !options?.inDirectorCard) return null;
    const error = shownErrors[field.id];
    const warning = shownWarnings[field.id];
    const errorId = fieldErrorId(item.id, field.id);
    const invalidProps = error
      ? { 'aria-invalid': true as const, 'aria-describedby': errorId }
      : {};
    const wordCount =
      field.type === 'textarea' && field.maxWords
        ? countWords(draft[field.id] ?? '')
        : null;

    return (
      <div
        key={field.id}
        // Ask VCFO live fill finds the field by step and key (repeat entries use their dotted key).
        data-ask-field={`${item.id}:${field.id}`}
        data-ask-field-type={field.type}
        className={fieldShellClass(field, compactChrome ? 'space-y-1.5' : 'space-y-2')}
      >
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-3">
            <Label
              htmlFor={`${item.id}-${field.id}`}
              className="flex-1 text-xs font-medium leading-snug text-ink-muted"
            >
              {field.label}
              {field.required && <span className="text-danger ml-0.5" aria-hidden>*</span>}
            </Label>
            <FieldReviewControls engagementId={engagementId} itemId={item.id} fieldId={field.id} label={field.label} />
            {field.helperText?.trim() ? <FieldInfoButton label={field.label} text={field.helperText.trim()} /> : null}
            <FieldHelpButton stepId={item.id} fieldId={field.id} label={field.label} />
            {(() => {
              // Help icon only where Ask VCFO has something to say about the field.
              const term = firstGlossaryTerm(field.label, GLOSSARY);
              return term ? <WhatsThisButton compact kind="field" refId={term.term} label={field.label} /> : null;
            })()}
            <FieldUnlockControl
              field={field}
              showUnlock={options?.showUnlock}
              isUnlocked={isFieldUnlockedForAdmin(field.id)}
              onToggle={() => toggleFieldUnlock(field.id)}
            />
          </div>
        </div>

        {isRepeatField(field) ? (
          <RepeatGroupEditor
            group={field}
            responses={draft}
            // A card field follows the same ownership rule as its grid cell: the client reads the
            // lead's DIN check (DR-01), and the lead reads the client's answers (DR-02).
            renderField={(sub) => (isCellReadOnly(sub.id) ? renderReadOnlyField(sub) : renderEditableField(sub))}
            grid={{
              onCellChange: (key, value) => setField(key, value),
              isCellReadOnly: (key) => isCellReadOnly(key),
              errors: shownErrors,
              engagementId,
            }}
            onAdd={() => {
              userEditedRef.current = true;
              setDraft((prev) => ({ ...prev, ...addRepeatEntry(prev, field).patch }));
              if (autoSaveEnabled) scheduleAutoSave(false);
            }}
            onRemove={(entryId) => {
              userEditedRef.current = true;
              setDraft((prev) => ({ ...prev, ...removeRepeatEntry(prev, field, entryId) }));
              setFieldErrors((prev) => {
                const next = { ...prev };
                for (const key of Object.keys(next)) {
                  if (key.startsWith(`${field.id}.${entryId}.`)) delete next[key];
                }
                return next;
              });
              if (autoSaveEnabled) scheduleAutoSave(false);
            }}
          />
        ) : item.id === 'pre-1' && field.id === 'directorCount' ? (
          <Pre1DirectorsView
            fields={fields}
            values={draft as Record<string, string>}
            errors={shownErrors}
            isCellReadOnly={isCellReadOnly}
            onCellChange={(key, value) => setField(key, value)}
            engagementId={engagementId}
            cards={
          <DirectorCards
            count={parseDirectorCount(draft)}
            values={draft as Record<string, string>}
            error={error}
            renderSlot={(n) =>
              fields
                .filter((f) => f.id.startsWith(`director${n}`) && !/^director\d+Din$/.test(f.id))
                .map((f) => renderEditableField({ ...f, showWhen: undefined, label: f.label.replace(/^Director \d+ — /, '') }, { inDirectorCard: true }))
            }
            onChange={(next) => {
              userEditedRef.current = true;
              setDraft(next);
              setFieldErrors((prev) => {
                const rest = { ...prev };
                delete rest.directorCount;
                return rest;
              });
              if (autoSaveEnabled) scheduleAutoSave(false);
            }}
          />
            }
          />
        ) : field.type === 'segmented' && field.options ? (
          <SegmentedPicker
            value={draft[field.id]?.trim() ? draft[field.id]! : null}
            options={field.options.map((opt) => ({ value: opt.value, label: opt.label }))}
            onChange={(next) => setField(field.id, next)}
            ariaLabel={field.label}
            ariaInvalid={Boolean(error)}
            ariaDescribedBy={error ? errorId : undefined}
            size="sm"
            className={cn('max-w-md', error && 'ring-1 ring-danger/40 rounded-md')}
          />
        ) : field.type === 'textarea' ? (
          <>
            <Textarea
              id={`${item.id}-${field.id}`}
              value={draft[field.id] ?? ''}
              onChange={(e) => setField(field.id, e.target.value)}
              onBlur={() => autoSaveEnabled && scheduleAutoSave(true)}
              placeholder={field.placeholder}
              rows={3}
              {...invalidProps}
              className={cn('milestone-form-textarea min-h-[72px] overflow-y-auto', error && 'border-danger')}
            />
            {field.maxWords != null && (
              <p
                className={cn(
                  'text-[12px] tabular-nums',
                  wordCount != null && wordCount > field.maxWords
                    ? 'text-danger'
                    : 'text-ink-muted',
                )}
              >
                {wordCount ?? 0} / {field.maxWords} words
              </p>
            )}
          </>
        ) : isPre1 && field.id.endsWith('Gender') && field.options ? (
          <div
            role="radiogroup"
            aria-label={field.label}
            {...invalidProps}
            className={cn(
              'inline-flex max-w-full flex-wrap gap-1 rounded-md border bg-surface-sunken/60 p-1',
              error ? 'border-danger' : 'border-line',
            )}
          >
            {field.options.map((opt) => {
              const selected = (draft[field.id] ?? '') === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setField(field.id, opt.value)}
                  className={cn(
                    'milestone-segment-option',
                    selected
                      ? 'bg-surface-raised text-ink shadow-sm ring-1 ring-line'
                      : 'text-ink-2 hover:bg-surface-raised/70 hover:text-ink',
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        ) : field.type === 'select' &&
          ((isPre6 &&
            (field.id === 'shareholderAuthorizedPerson' ||
              field.id === 'shareholderNominee')) ||
            field.options) ? (
          (() => {
            const dynamicOptions =
              isPre6 &&
              (field.id === 'shareholderAuthorizedPerson' ||
                field.id === 'shareholderNominee')
                ? getPre6DirectorNameOptions(draft, pre1Responses)
                : field.options ?? [];
            return (
          <Select
            value={draft[field.id] ?? ''}
            onValueChange={(v) => setField(field.id, v)}
          >
            <SelectTrigger
              id={`${item.id}-${field.id}`}
              {...invalidProps}
              className={cn('milestone-form-input', error && 'border-danger')}
            >
              <SelectValue placeholder="Select…" />
            </SelectTrigger>
            <SelectContent>
              {dynamicOptions.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
            );
          })()
        ) : field.type === 'file' ? (
          <div className="space-y-1.5">
            {draft[field.id]?.trim() ? (
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  {engagementId && isIncorpDraftUrlField(field.id) ? (
                    (() => {
                      const target = incorpDocTargetFromDraftField(field.id)!;
                      return (
                        <IncorporationDraftDocLink
                          engagementId={engagementId}
                          checklistItemId="pre-7"
                          doc={target.doc}
                          director={target.audience}
                          storagePath={draft[field.id]!}
                          label={field.label}
                          showDocxPreview={false}
                          docxPreviewPlaceholder="Word preview is in the Generate incorporation drafts panel at the top of this step — click Generate first."
                        />
                      );
                    })()
                  ) : (
                    <UploadedFilePreview storagePath={draft[field.id]!} label={field.label} />
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 shrink-0 px-2 text-xs"
                  disabled={uploadingField === field.id}
                  onClick={() => {
                    setField(field.id, '');
                    if (autoSaveEnabled) {
                      clearDebounce();
                      void performSave({ [field.id]: '' });
                    }
                  }}
                >
                  Remove
                </Button>
              </div>
            ) : null}
            <UploadTile
              label={draft[field.id]?.trim() ? 'Replace file' : 'Choose file'}
              hint={`PDF, DOCX, or image · max ${maxUploadSizeLabel()}`}
              busy={uploadingField === field.id}
              inputId={`${item.id}-${field.id}`}
              inputProps={invalidProps}
              accept={`${field.accept ?? '.pdf,image/*'},.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document`}
              className={cn('max-w-[320px]', error && '[&>label]:border-danger')}
              onPick={(file) => void handleFilePick(field.id, file)}
            />
          </div>
        ) : field.type === 'date' ? (
          item.id === 'pre-5' && field.id === 'nameApprovalExpiryDate' && !isClient ? (
            // SA-02: staff may change the expiry; the calculated date is the default and an
            // edited date is marked, with a way back to the calculated one.
            <div className="space-y-1.5">
              <NoirDatePicker
                id={`${item.id}-${field.id}`}
                value={draft[field.id] ?? ''}
                onChange={(v) => setField(field.id, v)}
                onBlur={() => autoSaveEnabled && scheduleAutoSave(true)}
                invalid={Boolean(error)}
                describedBy={error ? errorId : undefined}
                className={cn(error && 'border-danger')}
              />
              {(() => {
                const calculated = computeMcaNameApprovalExpiryDate(draft.nameApprovalDate ?? '');
                const value = draft[field.id]?.trim() ?? '';
                if (!calculated || !value || value === calculated) return null;
                return (
                  <p className="flex flex-wrap items-center gap-2 text-[12px] text-ink-muted">
                    <span className="rounded-sm bg-warning-soft px-1.5 py-0.5 font-medium text-warning">Edited</span>
                    Calculated date: {formatPre1DateDisplay(calculated) ?? calculated}
                    <button type="button" className="font-medium text-brand-text hover:underline" onClick={() => setField(field.id, calculated)}>
                      Use the calculated date
                    </button>
                  </p>
                );
              })()}
            </div>
          ) : item.id === 'pre-5' && field.id === 'nameApprovalExpiryDate' ? (
            <p
              className={cn(
                'text-sm leading-relaxed',
                draft[field.id]?.trim() ? 'text-ink' : 'text-ink-muted italic',
              )}
            >
              {draft[field.id]?.trim()
                ? formatPre1DateDisplay(draft[field.id]) ?? draft[field.id]
                : 'Set the approval date above to calculate expiry'}
            </p>
          ) : (
            <NoirDatePicker
              id={`${item.id}-${field.id}`}
              value={draft[field.id] ?? ''}
              onChange={(v) => setField(field.id, v)}
              onBlur={() => autoSaveEnabled && scheduleAutoSave(true)}
              invalid={Boolean(error)}
              describedBy={error ? errorId : undefined}
              className={cn(error && 'border-danger')}
            />
          )
        ) : derivedDisplayPlaceholder(item.id, field.id) ? (
          /* Derived from sibling answers — looks like a field, never typed. */
          <Input
            id={`${item.id}-${field.id}`}
            value={draft[field.id] ?? ''}
            readOnly
            tabIndex={-1}
            aria-readonly="true"
            placeholder={derivedDisplayPlaceholder(item.id, field.id) ?? undefined}
            className="milestone-form-input cursor-default bg-surface-sunken/40 text-ink focus-visible:ring-0"
          />
        ) : (
          <Input
            id={`${item.id}-${field.id}`}
            value={draft[field.id] ?? ''}
            onChange={(e) => setField(field.id, e.target.value)}
            onBlur={() => autoSaveEnabled && scheduleAutoSave(true)}
            placeholder={field.placeholder}
            {...invalidProps}
            className={cn('milestone-form-input', error && 'border-danger')}
            {...(isNicCodeInput(item.id, field.id)
              ? { inputMode: 'numeric' as const, maxLength: 5, pattern: '[0-9]*' }
              : {})}
          />
        )}

        {error && (
          <p id={errorId} tabIndex={-1} className="text-[12px] font-medium text-danger outline-none">
            {error}
          </p>
        )}
        {!error && warning && (
          <p className="text-[12px] text-warning">{warning}</p>
        )}
      </div>
    );
  };

  return renderEditableField;
}
