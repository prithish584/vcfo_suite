'use client';

import { useMemo, useReducer, useRef } from 'react';
import { ChecklistItem, getPreIncPhaseStep, StatusCode } from '@/data/checklist';
import { TaskInstance, ActivityEvent } from '@/data/engagements';
import { useApp } from '@/context/AppContext';
import { type ChecklistItemResponses } from '@/lib/checklist/checklist-responses';
import { hasResponseFormFields } from '@/lib/checklist/checklist-field-access';
import { cn } from '@/lib/utils';
import { toastSuccess } from '@/lib/toast-errors';
import { deriveChecklistDisplayStatus } from '@/lib/checklist/checklist-display-status';
import { useBoardResolutionProgress } from '@/hooks/use-board-resolution-progress';
import {
  checklistGateViewerFrom,
  gateActiveCatalog,
  gateDisplayStatus,
  getStepGate,
} from '@/lib/checklist/checklist-step-gate';
import { StepDetailContentView } from '@/components/admin/StepDetailContentSections';
import {
  EMPTY_STEP_ACTIVITY,
  computeLegacyStepTotals,
  stepDetailUiReducer,
  type StepProgress,
} from '@/components/admin/step-detail-progress';
import { UNDERLINE_TAB_TRIGGER } from '@/components/admin/step-tab-classes';
import { useFillsCompanySetup } from '@/hooks/use-fills-company-setup';

export interface StepDetailContentProps {
  item: ChecklistItem;
  task?: TaskInstance;
  engagementId: string;
  clientId?: string;
  responses?: ChecklistItemResponses;
  activity?: ActivityEvent[];
  onCompleted?: (taskId: string) => void;
  /** Sheet drawer vs full page */
  theme?: 'light' | 'dark';
  /** Called when user finishes (page: back; drawer: close) */
  onDone?: () => void;
  /** Defer milestone form until host is ready (drawer open) */
  contentReady?: boolean;
  /** Hide legacy Forms/Documents tabs (project-lead delivery steps use MilestoneResponseForm). */
  hideLegacyChecklist?: boolean;
  /** Hide read-only Documents checklist tab (intern portal — uploads live in MilestoneResponseForm). */
  hideDocumentsTab?: boolean;
  /** Hide expected-timeline / working-days SLA copy (intern portal). */
  hideDeadline?: boolean;
  /** Intern/lead: no Completed / In progress status words. */
  hideStatus?: boolean;
  /** Intern/lead: footer actions live on the form; skip the staff workspace rail. */
  hideWorkspaceRail?: boolean;
  /**
   * Who is looking. `client` renders the same workspace with every firm-side
   * control removed — no review accept/reject, no manager-approval request, no
   * "ask the client to fill this", no per-field unlock — and puts the response
   * form in its client variant.
   */
  viewer?: 'staff' | 'client';
  /**
   * Hard read-only, regardless of what the gate would allow the viewer to
   * edit. Staff opening a step as a client-shaped reader: the response form is
   * locked and the legacy checklist toggles are inert.
   */
  readOnly?: boolean;
  /**
   * The reader has nothing on this step yet — the client before the manager
   * accepts it, a manager or admin before the lead asks for approval. The step
   * is fully readable — this only swaps the body for the calm "what this step
   * captures" card instead of an empty form, and it is also what keeps
   * unreleased firm-side content (board resolution drafts included) off the page.
   */
  clientNothingYet?: boolean;
  /** Replaces the card's first line, e.g. for a manager waiting on the lead. */
  nothingYetIntro?: string;
}

const STATUS_TONE: Record<
  StatusCode,
  { dot: 'gold' | 'success' | 'warning' | 'danger' | 'info' | 'muted'; cls: string; clsLight: string }
> = {
  'not-started': {
    dot: 'muted',
    cls: 'text-ink-subtle',
    clsLight: 'text-ink-faint',
  },
  'in-progress': {
    dot: 'info',
    cls: 'text-info',
    clsLight: 'text-info',
  },
  'awaiting-client': {
    dot: 'warning',
    cls: 'text-warning',
    clsLight: 'text-warning',
  },
  completed: {
    dot: 'success',
    cls: 'text-positive',
    clsLight: 'text-positive',
  },
  overdue: {
    dot: 'danger',
    cls: 'text-danger',
    clsLight: 'text-danger',
  },
  'not-applicable': {
    dot: 'muted',
    cls: 'text-ink-subtle',
    clsLight: 'text-ink-faint',
  },
};

export function StepDetailContent(props: StepDetailContentProps) {
  const taskKey = props.task
    ? `${props.task.id}:${props.task.status}:${props.item.id}:${props.hideDocumentsTab}`
    : `no-task:${props.item.id}:${props.hideDocumentsTab}`;
  return <StepDetailContentInner key={taskKey} {...props} />;
}

function StepDetailContentInner({
  item,
  task,
  engagementId,
  clientId,
  responses,
  activity = EMPTY_STEP_ACTIVITY,
  onCompleted,
  theme = 'light',
  onDone,
  contentReady = true,
  hideLegacyChecklist = false,
  hideDocumentsTab = false,
  hideDeadline = false,
  hideStatus = false,
  hideWorkspaceRail = false,
  viewer = 'staff',
  readOnly = false,
  clientNothingYet = false,
  nothingYetIntro,
}: StepDetailContentProps) {
  const { updateTask, getStateForEngagement, engagements, user } = useApp();
  const fillsSetup = useFillsCompanySetup();
  const [ui, dispatchUi] = useReducer(
    stepDetailUiReducer,
    { progress: { forms: [], docs: [] }, tab: 'docs' as const, justCompleted: false },
    (initial) =>
      task
        ? stepDetailUiReducer(initial, { type: 'sync_task', task, item, hideDocumentsTab })
        : initial,
  );
  const onCompletedRef = useRef(onCompleted);
  onCompletedRef.current = onCompleted;

  const isLight = theme === 'light';
  const scopeId = engagementId ?? clientId;
  const isClientViewer = viewer === 'client';
  const hasClientFields = Boolean(
    scopeId && hasResponseFormFields(item, isClientViewer ? 'client' : 'admin'),
  );
  const showLegacyChecklist = !hideLegacyChecklist && !hasClientFields;

  const { progress, tab, justCompleted } = ui;
  const setProgress = (next: StepProgress | ((prev: StepProgress) => StepProgress)) => {
    dispatchUi({
      type: 'set_progress',
      progress: typeof next === 'function' ? next(ui.progress) : next,
    });
  };
  const setTab = (next: typeof tab) => dispatchUi({ type: 'set_tab', tab: next });

  const stepActivity = useMemo(() => {
    const needle = item.title.toLowerCase().split(' ').slice(0, 2).join(' ');
    return activity.filter(
      (a) =>
        a.target?.toLowerCase().includes(needle) ||
        item.forms.some((f) => a.target?.toLowerCase().includes(f.toLowerCase())),
    );
  }, [activity, item]);

  const totals = useMemo(() => {
    if (!showLegacyChecklist) return { done: 0, total: 0, pct: 0 };
    return computeLegacyStepTotals(item, progress, hideDocumentsTab);
  }, [item, progress, showLegacyChecklist, hideDocumentsTab]);

  const applyProgressUpdate = (nextProgress: StepProgress) => {
    if (readOnly) return;
    dispatchUi({ type: 'set_progress', progress: nextProgress });
    if (!task || !showLegacyChecklist) return;

    const { done, total } = computeLegacyStepTotals(item, nextProgress, hideDocumentsTab);
    if (total > 0 && done === total && task.status !== 'completed') {
      updateTask(task.id, { status: 'completed' });
      dispatchUi({ type: 'set_just_completed', value: true });
      onCompletedRef.current?.(task.id);
      toastSuccess('Step marked complete', `${item.title} — workspace updated.`);
    } else if (done > 0 && done < total && task.status === 'not-started') {
      updateTask(task.id, { status: 'in-progress' });
    }
  };

  const toggleForm = (f: string) =>
    applyProgressUpdate({
      ...progress,
      forms: progress.forms.includes(f)
        ? progress.forms.filter((x) => x !== f)
        : [...progress.forms, f],
    });

  const toggleDoc = (d: string) =>
    applyProgressUpdate({
      ...progress,
      docs: progress.docs.includes(d)
        ? progress.docs.filter((x) => x !== d)
        : [...progress.docs, d],
    });

  const markAll = () =>
    applyProgressUpdate({
      forms: [...item.forms],
      docs: hideDocumentsTab ? progress.docs : [...item.infoRequired],
    });

  const engagement = engagements.find((e) => e.id === engagementId);
  const checklistState = engagement ? getStateForEngagement(engagement) : {};
  const itemState = checklistState[item.id];
  const { snapshot: brSnapshot } = useBoardResolutionProgress(engagementId);
  const stepGate = getStepGate(
    gateActiveCatalog(
      checklistState,
      checklistGateViewerFrom(isClientViewer ? 'client' : 'admin', user?.role),
      { fillsSetup },
    ),
    item.id,
  );
  const status = gateDisplayStatus(
    deriveChecklistDisplayStatus(item.id, item, itemState, brSnapshot),
    stepGate,
  );
  const tone = STATUS_TONE[status];
  const statusCls = isLight ? tone.clsLight : tone.cls;
  const preIncPhaseStep = item.bucket === 'pre-inc' ? getPreIncPhaseStep(item.id) : null;

  const rowBtn = (done: boolean) =>
    cn(
      'w-full flex min-h-11 items-center gap-3 px-3 py-2 border-1.5 rounded-md text-left transition-colors',
      done
        ? 'border-line bg-surface-raised'
        : 'border-line hover:border-line-strong hover:bg-surface-sunken/60',
    );

  /* Step tabs (rule R-11, N4): underline tabs for the views of one step. */
  const tabTrigger = UNDERLINE_TAB_TRIGGER;

  const emptyCopy = isLight ? 'text-ink-faint' : 'text-ink-muted';
  const bodyText = (done: boolean) =>
    isLight
      ? done
        ? 'text-ink'
        : 'text-ink-muted'
      : done
        ? 'text-ink'
        : 'text-ink-muted';

  const viewProps = {
    item,
    task,
    engagementId,
    clientId,
    responses,
    activity,
    onCompleted,
    theme,
    onDone,
    contentReady,
    hideLegacyChecklist,
    hideDocumentsTab,
    hideDeadline,
    hideStatus,
    hideWorkspaceRail,
    isClientViewer,
    formReadOnly: readOnly ? true : undefined,
    clientNothingYet,
    nothingYetIntro,
    progress,
    setProgress,
    tab,
    setTab,
    justCompleted,
    isLight,
    scopeId,
    hasClientFields,
    showLegacyChecklist,
    stepActivity,
    totals,
    engagement,
    itemState,
    status,
    tone,
    statusCls,
    preIncPhaseStep,
    toggleForm,
    toggleDoc,
    markAll,
    rowBtn,
    tabTrigger,
    emptyCopy,
    bodyText,
    brSnapshot,
    stepGate,
  };
  return <StepDetailContentView {...viewProps} />;
}
