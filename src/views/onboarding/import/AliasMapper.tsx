'use client';

import { useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FilterSelect } from '@/components/ui/native-select';
import { ACTIVITY_SEED } from '@/data/compliance-activities';
import { COMPLIANCE_OBLIGATIONS } from '@/lib/compliance/obligations-seed';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import type { TrackerImportView } from '@/db/repositories/compliance-imports';
import { useTrackerImport, type AliasChoice } from './use-tracker-import';

type Unmapped = NonNullable<TrackerImportView['summary']>['unmapped'][number];

/** Every answer a mapping can give, as one select: a filing, an activity, or nothing to import. */
function useTargetOptions() {
  return useMemo(() => {
    const filings = [
      { value: 'o:it-advance-tax', label: 'Filing: Advance tax (quarter from the row)' },
      { value: 'o:mca-msme-1', label: 'Filing: MSME-1 (half-year from the row)' },
      ...COMPLIANCE_OBLIGATIONS.map((o) => ({ value: `o:${o.id}`, label: `Filing: ${o.particular}` })),
    ].sort((a, b) => a.label.localeCompare(b.label));
    const activities = ACTIVITY_SEED.map((a) => ({ value: `a:${a.id}`, label: `Activity: ${a.name}` })).sort((a, b) => a.label.localeCompare(b.label));
    return [{ value: '', label: 'Choose what this row is…' }, { value: 'ignore', label: 'Ignore: not a filing to import' }, ...filings, ...activities];
  }, []);
}

function choiceOf(pair: Unmapped, value: string, wholeAct: boolean): AliasChoice | null {
  const scope = wholeAct ? 'act' : 'pair';
  if (value === 'ignore') return { act: pair.act, form: pair.form, target: 'ignore', scope };
  if (value.startsWith('o:')) return { act: pair.act, form: pair.form, target: 'obligation', obligationId: value.slice(2), scope };
  if (value.startsWith('a:')) return { act: pair.act, form: pair.form, target: 'activity', activityKey: value.slice(2), scope };
  return null;
}

function MappingRow({ pair, importId, engagementId, canMap }: { pair: Unmapped; importId: string; engagementId: string; canMap: boolean }) {
  const { saveAlias } = useTrackerImport(engagementId, importId);
  const options = useTargetOptions();
  const [value, setValue] = useState('');
  const [wholeAct, setWholeAct] = useState(false);
  const wholeActId = useId();
  const choice = choiceOf(pair, value, wholeAct);

  const save = () => {
    if (!choice) return;
    saveAlias.mutate(
      { id: importId, choice },
      {
        onSuccess: () => toastSuccess('Mapping saved for the firm', 'This import was checked again; the next client with this row needs no fix.'),
        onError: (err) => toastError('Could not save the mapping', errorMessage(err)),
      },
    );
  };

  return (
    <li className="space-y-2 py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0 text-[13px] text-ink">
          <span className="font-medium">{pair.act || '(no act)'}</span>
          {pair.form ? <span className="text-ink-muted"> · {pair.form}</span> : null}
        </div>
        <span className="text-[12px] text-ink-muted">
          {pair.rows} row{pair.rows === 1 ? '' : 's'}
        </span>
      </div>
      {canMap ? (
        <div className="flex flex-wrap items-center gap-2">
          <FilterSelect aria-label={`What "${pair.act} ${pair.form}" is`} options={options} value={value} onChange={(e) => setValue(e.target.value)} className="max-w-full" />
          {pair.form ? (
            <label htmlFor={wholeActId} className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
              <Checkbox id={wholeActId} checked={wholeAct} onCheckedChange={(v) => setWholeAct(v === true)} />
              Every form under this act
            </label>
          ) : null}
          <Button size="sm" onClick={save} disabled={!choice || saveAlias.isPending}>
            {saveAlias.isPending ? 'Saving…' : 'Save for the firm'}
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/**
 * The rows no mapping covers. A manager or admin says once what each act and form is: a filing,
 * an activity, or nothing to import. The answer is a firm mapping, read before the default rules
 * for every later import, so the next client with the same row needs no fix.
 */
export function AliasMapper({ view, canMap }: { view: TrackerImportView; canMap: boolean }) {
  const unmapped = view.summary?.unmapped ?? [];
  if (!unmapped.length) return null;
  return (
    <section className="space-y-1 rounded-md border border-warning-mid/40 bg-warning-soft/40 p-3">
      <h4 className="text-[13px] font-medium text-ink">
        {unmapped.length} kind{unmapped.length === 1 ? '' : 's'} of row not mapped
      </h4>
      <p className="text-[12.5px] text-ink-muted">
        {canMap
          ? 'Say what each one is. The firm keeps the answer, so the next client needs no fix.'
          : 'A manager or admin maps these rows. The firm keeps the answer for every client.'}
      </p>
      <ul className="divide-y divide-line-soft">
        {unmapped.map((pair) => (
          <MappingRow key={`${pair.actKey}|${pair.formKey}`} pair={pair} importId={view.id} engagementId={view.engagementId} canMap={canMap && view.status === 'preview'} />
        ))}
      </ul>
    </section>
  );
}
