'use client';

import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { FilterSelect } from '@/components/ui/native-select';
import { toastSaved } from '@/components/ui/toast-saved';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { errorMessage, toastError } from '@/lib/toast-errors';
import { MEETING_MODES, MEETING_TYPES, MODE_LABEL, TYPE_LABEL, type MeetingMode, type MeetingType } from '@/lib/board-meetings/model';
import { addDaysIso, todayIst } from '@/lib/board-meetings/dates';
import { useCreateMeeting, useDirectors, useMeetings } from '@/hooks/use-board-meetings';
import { PAST_RESOLUTIONS, presentQuorum } from '@/lib/board-meetings/past-meeting';
import type { DirectorDto } from '@/lib/board-meetings/wire';
import { Field } from './parts';
import type { LockedClient } from '@/views/compliances/compliance-scope';
import { MEETINGS_AFTER_COI, meetingReadyCompanies, type MeetingCompany } from './view-model';

export type { MeetingCompany };

/**
 * NEW MEETING — company, kind, type, date, time and mode; "Copy the agenda and directors from
 * the last meeting" is on when there is one. Creating it adds the linked task and opens the
 * meeting page on the Notice tab.
 */
export function NewMeetingDialog({
  open,
  onOpenChange,
  companies,
  defaultCompany,
  lockedClient,
  basePath,
  openHref,
  postInc = false,
  defaultType,
  defaultHeld = false,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  companies: MeetingCompany[];
  defaultCompany?: string;
  /** Inside one client's record: the meeting is for that client and the dialog does not ask for one. */
  lockedClient?: LockedClient;
  basePath: string;
  /** Where the new meeting opens; inside a client record it stays in the record. */
  openHref?: (meetingId: string, tab: 'mom' | 'notice') => string;
  postInc?: boolean;
  defaultType?: MeetingType;
  /** Opens on "This meeting already happened", dated today (the first meeting step's "Already held"). */
  defaultHeld?: boolean;
}) {
  const router = useRouter();
  const create = useCreateMeeting();
  // Stage gate: only incorporated companies can hold a meeting.
  const ready = meetingReadyCompanies(companies);
  const [company, setCompany] = useState(lockedClient?.id ?? ready.find((c) => c.id === defaultCompany)?.id ?? ready[0]?.id ?? '');
  const incorporatedOn = companies.find((c) => c.id === company)?.incorporatedOn ?? undefined;
  const [kind, setKind] = useState<'board' | 'agm' | 'egm'>('board');
  // Null until the user picks: a company with no earlier meeting gets "First board meeting".
  const [picked, setPicked] = useState<MeetingType | null>(defaultType ?? (postInc ? 'first' : null));
  const [date, setDate] = useState(defaultHeld ? todayIst() : addDaysIso(todayIst(), 21));
  const [time, setTime] = useState('11:00');
  const [mode, setMode] = useState<MeetingMode>('vc');
  const [venue, setVenue] = useState('');
  const [copy, setCopy] = useState(true);
  const [held, setHeld] = useState(defaultHeld);
  // A meeting that already happened: who was there, what was decided, and the signed minutes.
  const [present, setPresent] = useState<string[]>([]);
  const [passed, setPassed] = useState<string[]>([]);
  const [minutes, setMinutes] = useState<File | null>(null);
  const past = useMeetings(company || null, open && Boolean(company));
  const last = (past.data ?? []).find((m) => m.status !== 'cancelled');
  const type: MeetingType = picked ?? (kind === 'board' && !last ? 'first' : 'quarterly');
  const today = todayIst();
  const canBeHeld = Boolean(date) && date <= today;
  const asHeld = held && canBeHeld;
  const fieldId = useId();
  const directors = useDirectors(asHeld ? company : null, true);
  const inOffice = (directors.data ?? []).filter((d) => inOfficeOn(d, date));
  const quorum = presentQuorum(present.filter((id) => inOffice.some((d) => d.id === id)).length, inOffice.length);
  // Why the meeting cannot be created yet, in form order; each reason moves to its field.
  const blocker = firstBlocker([
    {
      when: !company,
      reason: ready.length === 0 && !lockedClient ? 'No incorporated company yet' : 'Pick a company',
      to: lockedClient || ready.length === 0 ? undefined : `${fieldId}-company`,
    },
    { when: !date, reason: 'Pick the date', to: `${fieldId}-date` },
    { when: !time, reason: 'Pick the time', to: `${fieldId}-time` },
    { when: asHeld && !quorum.ok, reason: `Tick the directors present (${quorum.needed} for a quorum)`, to: `${fieldId}-present` },
  ]);

  const submit = () =>
    create.mutate(
      {
        engagementId: company,
        kind,
        meetingType: type,
        meetingDate: date,
        meetingTime: time,
        mode,
        venue: venue.trim() || undefined,
        postInc,
        copyFromLast: Boolean(last) && copy,
        alreadyHeld: asHeld,
        ...(asHeld
          ? {
              presentDirectorIds: present.filter((id) => inOffice.some((d) => d.id === id)),
              resolutionsPassed: passed,
              signedMinutes: minutes,
            }
          : {}),
      },
      {
        onSuccess: (m) => {
          onOpenChange(false);
          if (m.minutesError) toastError('The meeting is saved, but the signed minutes did not upload', m.minutesError);
          const sub = !asHeld
            ? `${m.meetingNo} · draft the notice next`
            : minutes && !m.minutesError
              ? `${m.meetingNo} · signed minutes filed. No email went to the directors.`
              : `${m.meetingNo} · upload the signed minutes next. No email goes to the directors.`;
          toastSaved(asHeld ? 'Meeting recorded' : 'Meeting created', { sub });
          const next = asHeld ? 'mom' : 'notice';
          router.push(openHref ? openHref(m.id, next) : `${basePath}/obligations/meetings/${m.id}?tab=${next}`);
        },
        onError: (e) => toastError('Could not create the meeting', errorMessage(e)),
      },
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{defaultHeld ? 'Record a meeting already held' : 'New meeting'}</DialogTitle>
          <DialogDescription>{asHeld ? 'Enter what happened. No email goes to any director.' : 'Lead drafts, manager approves, VCFO emails.'}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-4">
          {lockedClient ? null : (
            <Field label="Company" className="col-span-2">
              <FilterSelect id={`${fieldId}-company`} size="md" value={company} onChange={(e) => setCompany(e.target.value)} options={ready.map((c) => ({ value: c.id, label: c.name }))} />
            </Field>
          )}
          <Field label="Meeting">
            <FilterSelect
              size="md"
              value={kind}
              onChange={(e) => setKind(e.target.value as 'board' | 'agm' | 'egm')}
              options={[
                { value: 'board', label: 'Board meeting' },
                { value: 'agm', label: 'Annual general meeting' },
                { value: 'egm', label: 'Extraordinary general meeting' },
              ]}
            />
          </Field>
          <Field label="Type">
            <FilterSelect size="md" value={type} onChange={(e) => setPicked(e.target.value as MeetingType)} options={MEETING_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))} />
          </Field>
          <Field label="Date">
            <Input id={`${fieldId}-date`} type="date" value={date} min={incorporatedOn} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Time (IST)">
            <Input id={`${fieldId}-time`} type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
          <Field label="Mode">
            <FilterSelect size="md" value={mode} onChange={(e) => setMode(e.target.value as MeetingMode)} options={MEETING_MODES.map((m) => ({ value: m, label: MODE_LABEL[m] }))} />
          </Field>
          <Field label={mode === 'vc' ? 'Venue (deemed venue, optional)' : 'Venue'}>
            <Input value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Registered office" />
          </Field>
          {canBeHeld ? (
            <label htmlFor="meeting-already-held" className="col-span-2 flex items-start gap-2.5 rounded-md bg-surface-sunken px-3 py-2.5 text-[14px]">
              <Checkbox id="meeting-already-held" className="mt-0.5" checked={held} onCheckedChange={(c) => setHeld(c === true)} />
              <span>
                This meeting already happened
                <span className="block text-[12.5px] text-ink-muted">Recorded as held. No email goes to any director.</span>
              </span>
            </label>
          ) : null}
          {asHeld ? (
            <PastMeetingFields
              fieldId={fieldId}
              directors={inOffice}
              loading={directors.isLoading}
              present={present}
              onPresent={setPresent}
              passed={passed}
              onPassed={setPassed}
              minutes={minutes}
              onMinutes={setMinutes}
              quorum={quorum}
            />
          ) : null}
          {last && !asHeld ? (
            <label className="col-span-2 flex items-center gap-2.5 text-[14px]">
              <Checkbox checked={copy} onCheckedChange={(c) => setCopy(c === true)} />
              Copy the agenda and recipients from {last.meetingNo}
            </label>
          ) : null}
        </div>
        <DialogFooter>
          <SubmitBlockNote id={`${fieldId}-why`} blocker={blocker} className="sm:mr-auto" />
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={Boolean(blocker) || create.isPending} aria-describedby={blocker ? `${fieldId}-why` : undefined}>
            {create.isPending ? 'Saving…' : asHeld ? 'Record meeting' : 'Create and draft notice'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * "New task" on Obligations asks Task or Meeting. Leads cannot create tasks, so they get a
 * plain "New meeting" button. A board meeting is ROC work, so the caller passes
 * `showMeeting={false}` everywhere but the ROC / MCA view: the menu then shows a plain
 * "New task" button, or nothing for a role that cannot create tasks.
 */
export function NewWorkMenu({
  canCreateTask,
  onTask,
  companies,
  defaultCompany,
  lockedClient,
  basePath,
  openHref,
  showMeeting = true,
}: {
  canCreateTask: boolean;
  onTask: () => void;
  companies: MeetingCompany[];
  defaultCompany?: string;
  lockedClient?: LockedClient;
  basePath: string;
  openHref?: (meetingId: string, tab: 'mom' | 'notice') => string;
  /** False outside the ROC / MCA view: no Meeting option and no "New meeting" button. */
  showMeeting?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!showMeeting) {
    return canCreateTask ? (
      <Button size="sm" onClick={onTask}>
        <Plus aria-hidden /> New task
      </Button>
    ) : null;
  }
  // Stage gate: no meeting before the Certificate of Incorporation (of the locked client, or of
  // at least one company in the list).
  const canMeet = lockedClient
    ? !companies.some((c) => c.id === lockedClient.id && c.preIncorporation)
    : meetingReadyCompanies(companies).length > 0;
  return (
    <>
      {canCreateTask ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm">
              <Plus aria-hidden /> New task <ChevronDown className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onTask}>Task</DropdownMenuItem>
            {canMeet ? (
              <DropdownMenuItem onSelect={() => setOpen(true)}>Meeting</DropdownMenuItem>
            ) : (
              <DropdownMenuItem disabled className="flex-col items-start gap-0.5">
                Meeting
                <span className="text-[12px] text-ink-muted">{MEETINGS_AFTER_COI}</span>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : canMeet ? (
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus aria-hidden /> New meeting
        </Button>
      ) : (
        <span className="inline-flex items-center gap-2" title={MEETINGS_AFTER_COI}>
          <SubmitBlockNote id="new-meeting-after-coi" blocker={{ when: true, reason: 'Needs incorporation first' }} />
          <Button size="sm" disabled aria-describedby="new-meeting-after-coi">
            <Plus aria-hidden /> New meeting
          </Button>
        </span>
      )}
      {open && canMeet ? <NewMeetingDialog open={open} onOpenChange={setOpen} companies={companies} defaultCompany={defaultCompany} lockedClient={lockedClient} basePath={basePath} openHref={openHref} /> : null}
    </>
  );
}

/** Mirrors the server: a director counts when appointed on or before the date and not ceased before it. */
function inOfficeOn(d: DirectorDto, date: string): boolean {
  if (d.appointedOn && d.appointedOn > date) return false;
  if (d.ceasedOn && d.ceasedOn < date) return false;
  return true;
}

const toggle = (list: string[], id: string, on: boolean) => (on ? [...new Set([...list, id])] : list.filter((x) => x !== id));

/**
 * "This meeting already happened": the directors present (checked for quorum), the decisions
 * taken, and the minutes the directors signed. The signed minutes are optional here; the meeting
 * stays open on its MoM tab until they are uploaded.
 */
function PastMeetingFields({
  fieldId,
  directors,
  loading,
  present,
  onPresent,
  passed,
  onPassed,
  minutes,
  onMinutes,
  quorum,
}: {
  fieldId: string;
  directors: DirectorDto[];
  loading: boolean;
  present: string[];
  onPresent: (v: string[]) => void;
  passed: string[];
  onPassed: (v: string[]) => void;
  minutes: File | null;
  onMinutes: (f: File | null) => void;
  quorum: { ok: boolean; needed: number };
}) {
  return (
    <>
      <fieldset id={`${fieldId}-present`} className="col-span-2 m-0 grid gap-1.5 border-0 p-0">
        <legend className="mb-1 text-[13px] font-medium">Directors present</legend>
        {loading ? <span className="text-[13px] text-ink-muted">Loading directors…</span> : null}
        {!loading && directors.length === 0 ? <span className="text-[13px] text-ink-muted">No director was in office on this date. Add directors first.</span> : null}
        {directors.map((d) => (
          <label key={d.id} className="flex items-center gap-2.5 text-[14px]">
            <Checkbox checked={present.includes(d.id)} onCheckedChange={(c) => onPresent(toggle(present, d.id, c === true))} />
            {d.name}
            {d.din ? <span className="text-[12.5px] text-ink-muted">DIN {d.din}</span> : null}
          </label>
        ))}
        {directors.length > 0 ? (
          <span className={quorum.ok ? 'text-[12.5px] text-ink-muted' : 'text-[12.5px] text-danger'}>
            Quorum: {quorum.needed} of {directors.length} (Sec 174).
          </span>
        ) : null}
      </fieldset>
      <fieldset className="col-span-2 m-0 grid gap-1.5 border-0 p-0">
        <legend className="mb-1 text-[13px] font-medium">Resolutions passed</legend>
        {PAST_RESOLUTIONS.map((r) => (
          <label key={r.id} className="flex items-center gap-2.5 text-[14px]">
            <Checkbox checked={passed.includes(r.id)} onCheckedChange={(c) => onPassed(toggle(passed, r.id, c === true))} />
            {r.label}
          </label>
        ))}
      </fieldset>
      <Field label="Signed minutes (PDF, optional)" className="col-span-2">
        <Input id={`${fieldId}-minutes`} type="file" accept="application/pdf" onChange={(e) => onMinutes(e.target.files?.[0] ?? null)} />
        <span className="mt-1 block text-[12.5px] text-ink-muted">
          {minutes ? 'Filed as the signed copy and locked.' : 'You can upload it later on the MoM tab. The meeting stays open until then.'} Upload the attendance sheet on the first board meeting step.
        </span>
      </Field>
    </>
  );
}
