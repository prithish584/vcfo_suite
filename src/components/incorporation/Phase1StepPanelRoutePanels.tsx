'use client';

import Link from 'next/link';
import { CheckCircle2, Clock, FileText, Upload } from 'lucide-react';
import { getItem } from '@/data/checklist';
import {
  computeMcaNameApprovalExpiryDate,
  extractItemResponses,
  type ChecklistItemResponses,
} from '@/lib/checklist/checklist-responses';
import { formatPre1DateDisplay } from '@/lib/checklist/checklist-pre1-validation';
import { isDeliveredToClient, type ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';
import { isLeadRequestPending } from '@/lib/checklist/checklist-item-review';
import { ManagerBoardResolutionReview } from '@/components/incorporation/ManagerBoardResolutionReview';
import { BoardResolutionDocCards } from '@/components/incorporation/BoardResolutionDocCards';
import { BoardResolutionClientEdit } from '@/components/incorporation/BoardResolutionClientEdit';
import { clientBoardResolutionPath } from '@/lib/projects/project-step-path';
import { incorpDraftDocLinksFromResponses } from '@/lib/incorporation-docs/client';
import {
  filterClientVisibleIncorpDrafts,
  hasAnyClientVisibleIncorpDraft,
} from '@/lib/incorporation-docs/share';
import { cn } from '@/lib/utils';
import { IncorporationDraftsZipLink } from '@/components/incorporation/IncorporationDraftsZipLink';
import { IncorporationDocsBulkShareBar } from '@/components/incorporation/IncorporationDocsBulkShareBar';
import { MilestoneFileDisplay } from '@/components/incorporation/MilestoneFileDisplay';
import { hasPre7OtherAttachments } from '@/lib/checklist/checklist-pre7-other-attachments';
import {
  PanelShell,
  Pre7OtherAttachmentsList,
  DraftDocLinksList,
  Pre8DeliveredDraftDocsPanel,
} from '@/components/incorporation/Phase1StepPanelParts';
import type { Phase1StepPanelRoutesProps } from '@/components/incorporation/Phase1StepPanelSections';

export function Phase1Pre2Panel(props: Phase1StepPanelRoutesProps) {
  const { engagement, className, isClient, isIntern, brStatus, itemState, getStateForEngagement } = props;
    if (!engagement) return null;

    // BR-01: the Lead sees the generated draft on the step too. The generate and send buttons
    // stay in the form-card footer (`aboveFooterActions`). The client's edit (BR-04, BR-05) is the
    // Lead's to receive, correct and send back, so it shows once the draft is with the client.
    if (isIntern) {
      if (brStatus === 'loading') return null;
      return (
        <div className={className}>
          <PanelShell title="Draft Board Resolution">
            <BoardResolutionDocCards engagement={engagement} doc={props.brDoc ?? null} step="draft" viewerRole="intern" />
            {brStatus === 'finalized' ? <BoardResolutionClientEdit engagementId={engagement.id} viewerRole="intern" /> : null}
          </PanelShell>
        </div>
      );
    }

    if (!isClient) {
      return (
        <div className={className}>
          <PanelShell title="Draft Board Resolution">
            {engagement && brStatus !== 'loading' ? (
              <div className="mb-3">
                <BoardResolutionDocCards engagement={engagement} doc={props.brDoc ?? null} step="draft" viewerRole={props.role} />
                {brStatus === 'finalized' ? <BoardResolutionClientEdit engagementId={engagement.id} viewerRole={props.role ?? 'manager'} /> : null}
              </div>
            ) : null}
            {brStatus === 'loading' && <p className="text-ink-faint">Checking status…</p>}
            {brStatus === 'none' && (
              <p className="text-ink-faint">
                Not generated yet.
              </p>
            )}
            {brStatus === 'draft' && (
              <p className="flex items-center gap-1.5 text-ink-muted">
                <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden />
                {isLeadRequestPending(itemState as ChecklistItemStateSlice | undefined)
                  ? 'Sent for your approval. Read the document and the Client Details, then approve or send it back.'
                  : 'Draft in progress — the project lead sends it for your approval when it is ready.'}
              </p>
            )}
            {brStatus === 'finalized' && (
              <p className="flex items-center gap-1.5 text-positive">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Finalized and shared with client for review.
              </p>
            )}
            {brStatus === 'signed' && (
              <p className="flex items-center gap-1.5 text-positive">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Client has uploaded a signed copy (Step 3).
              </p>
            )}
            {brStatus !== 'loading' && brStatus !== 'none' ? (
              <div className="mt-4">
                <ManagerBoardResolutionReview
                  engagement={engagement}
                  pre2State={itemState as ChecklistItemStateSlice | undefined}
                  pre1State={getStateForEngagement(engagement)['pre-1'] as ChecklistItemStateSlice | undefined}
                />
              </div>
            ) : null}
          </PanelShell>
        </div>
      );
    }

    return (
      <div className={className}>
        <PanelShell title="Draft Board Resolution">
          {engagement && brStatus !== 'loading' ? (
            <div className="mb-3">
              <BoardResolutionDocCards engagement={engagement} doc={props.brDoc ?? null} step="draft" viewerRole="client" />
              {brStatus === 'finalized' ? <BoardResolutionClientEdit engagementId={engagement.id} viewerRole="client" /> : null}
            </div>
          ) : null}
          {brStatus === 'loading' && (
            <p className="text-ink-faint">Checking status…</p>
          )}
          {brStatus === 'none' || brStatus === 'draft' ? (
            <p>Not finalized yet.</p>
          ) : (
            <>
              <p className="flex items-center gap-1.5 text-positive">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Draft board resolution released — download and review before signing in Step 3.
              </p>
              <Link
                href={clientBoardResolutionPath()}
                className="inline-flex items-center gap-1.5 text-brand-text hover:underline font-medium"
              >
                <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden />
                View draft board resolution
              </Link>
            </>
          )}
        </PanelShell>
      </div>
    );
}

export function Phase1Pre3Panel(props: Phase1StepPanelRoutesProps) {
  const { className, isClient, brStatus } = props;
    if (isClient) {
      return (
        <div className={className}>
          <PanelShell title="Signed Board Resolution">
            {props.engagement && brStatus !== 'loading' ? (
              <div className="mb-3">
                <BoardResolutionDocCards engagement={props.engagement} doc={props.brDoc ?? null} step="signed" viewerRole={isClient ? 'client' : props.role} onDocChange={props.onBrDocChange} />
              </div>
            ) : null}
            {brStatus === 'signed' ? (
              <p className="flex items-center gap-1.5 text-positive">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Signed copy uploaded — your engagement team has received it.
              </p>
            ) : (
              <p className="flex items-center gap-1.5 text-ink-faint">
                <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Signed copy not uploaded yet.
              </p>
            )}
            {/* The upload area is in the card above; the board resolution page replaces a signed copy. */}
            {brStatus === 'signed' && (
              <Link
                href={clientBoardResolutionPath()}
                className="inline-flex items-center gap-1.5 text-brand-text hover:underline font-medium"
              >
                <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden />
                View or replace signed copy
              </Link>
            )}
            {brStatus === 'none' || brStatus === 'draft' ? (
              <p className="text-ink-faint">
                Available once your engagement team finalizes the draft board resolution.
              </p>
            ) : null}
          </PanelShell>
        </div>
      );
    }

    return (
      <div className={className}>
        <PanelShell title="Signed Board Resolution">
            {props.engagement && brStatus !== 'loading' ? (
              <div className="mb-3">
                <BoardResolutionDocCards engagement={props.engagement} doc={props.brDoc ?? null} step="signed" viewerRole={isClient ? 'client' : props.role} onDocChange={props.onBrDocChange} />
              </div>
            ) : null}
          {brStatus === 'loading' && <p className="text-ink-faint">Checking status…</p>}
          {brStatus === 'signed' ? (
            <p className="flex items-center gap-1.5 text-positive">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
              Signed copy received from client.
            </p>
          ) : brStatus === 'finalized' ? (
            <p className="flex items-center gap-1.5 text-ink-faint">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden />
              Draft released — awaiting client upload of signed copy.
            </p>
          ) : (
            <p className="text-ink-faint">
              Finalize the draft board resolution in Step 2 before the client can sign.
            </p>
          )}
        </PanelShell>
      </div>
    );
}

export function Phase1Pre4Panel(props: Phase1StepPanelRoutesProps) {
  const { responses, className, isClient, brStatus, deliveredToClient } = props;
    const ack = responses.nameApplicationAcknowledgementUrl?.trim();
    const notes = responses.nameApplicationFilingNotes?.trim();

    if (isClient) {
      return (
        <div className={className}>
          <PanelShell title="Name Application">
            {deliveredToClient && ack ? (
              <>
                <p className="flex items-center gap-1.5 text-positive">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  Your name application has been filed with ROC.
                </p>
                <MilestoneFileDisplay
                  storagePath={ack}
                  label="ROC acknowledgement"
                />
              </>
            ) : (
              <p>Name application is being filed. Acknowledgement appears here when delivered.</p>
            )}
            {deliveredToClient && notes && <p className="text-ink-faint">{notes}</p>}
          </PanelShell>
        </div>
      );
    }

    return (
      <div className={className}>
        <PanelShell>
          {brStatus === 'signed' ? (
            <p className="text-positive">Signed board resolution is on file.</p>
          ) : (
            <p className="text-ink-faint">
              Awaiting signed board resolution from the client (Step 3).
            </p>
          )}
        </PanelShell>
      </div>
    );
}

export function Phase1Pre5Panel(props: Phase1StepPanelRoutesProps) {
  const { responses, className, isClient, deliveredToClient } = props;
    const approvedName = responses.approvedCompanyName?.trim();
    const approvalDate = responses.nameApprovalDate?.trim();
    const expiryDate =
      responses.nameApprovalExpiryDate?.trim() ||
      (approvalDate ? computeMcaNameApprovalExpiryDate(approvalDate) : '');
    const letter = responses.mcaApprovalLetterUrl?.trim();

    if (!isClient) return null;

    return (
      <div className={className}>
        <PanelShell title="Name Approval">
          {deliveredToClient && (approvedName || approvalDate || expiryDate || letter) ? (
            <dl className="space-y-2">
              {approvedName && (
                <div>
                  <dt className="text-[10px] text-ink-faint">
                    Approved name
                  </dt>
                  <dd className="text-ink font-medium">{approvedName}</dd>
                </div>
              )}
              {approvalDate && (
                <div>
                  <dt className="text-[10px] text-ink-faint">
                    Approval date
                  </dt>
                  <dd>{formatPre1DateDisplay(approvalDate) ?? approvalDate}</dd>
                </div>
              )}
              {expiryDate && (
                <div>
                  <dt className="text-[10px] text-ink-faint">
                    Expiry date
                  </dt>
                  <dd>{formatPre1DateDisplay(expiryDate) ?? expiryDate}</dd>
                </div>
              )}
              {letter && (
                <div>
                  <dt className="text-[10px] text-ink-faint">
                    Approval letter
                  </dt>
                  <dd>
                    <MilestoneFileDisplay storagePath={letter} label="MCA approval letter" />
                  </dd>
                </div>
              )}
            </dl>
          ) : (
            <p>
              Name approval: about 4 to 5 working days.
            </p>
          )}
        </PanelShell>
      </div>
    );
}

export function Phase1Pre7Panel(props: Phase1StepPanelRoutesProps) {
  const { responses, className, isClient, deliveredToClient } = props;
    const nrDsc = responses.nrDirectorDscSuccessMessageUrl?.trim();
    const residentDsc = responses.residentDirectorDscSuccessMessageUrl?.trim();
    const hasDsc = Boolean(nrDsc || residentDsc);
    const kycStatus = responses.kycReviewStatus?.trim();
    const kycNotes = responses.kycReviewNotes?.trim();
    const hasOtherAttachments = hasPre7OtherAttachments(responses);
    const hasDeliveredContent =
      deliveredToClient && (hasDsc || hasOtherAttachments);

    if (isClient) {
      return (
        <div className={className}>
          <PanelShell title="KYC Review & DSC">
            {hasDeliveredContent ? (
              <>
                <p className="flex items-center gap-1.5 text-positive">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  Your engagement team has completed KYC review and shared DSC proof.
                </p>
                {kycStatus && (
                  <div>
                    <p className="text-[10px] text-ink-faint">
                      KYC review status
                    </p>
                    <p className="text-ink font-medium capitalize">
                      {kycStatus === 'corrections-requested'
                        ? 'Corrections requested'
                        : kycStatus}
                    </p>
                  </div>
                )}
                {kycNotes && <p className="text-ink-faint">{kycNotes}</p>}
                {hasDsc && (
                  <div className="space-y-1">
                    <p className="text-[10px] text-ink-faint">
                      DSC success messages
                    </p>
                    {nrDsc && (
                      <MilestoneFileDisplay
                        storagePath={nrDsc}
                        label="DSC success — Non-resident Director"
                      />
                    )}
                    {residentDsc && (
                      <MilestoneFileDisplay
                        storagePath={residentDsc}
                        label="DSC success — Resident Director"
                      />
                    )}
                  </div>
                )}
                {hasOtherAttachments && (
                  <Pre7OtherAttachmentsList responses={responses} />
                )}
              </>
            ) : (
              <p>Not delivered yet</p>
            )}
          </PanelShell>
        </div>
      );
    }

    // The incorporation documents are listed, previewed and downloaded on the
    // document pack page, not on this step.
    return (
      <div className={cn('space-y-3', className)}>
        <Pre7OtherAttachmentsList responses={responses} />
      </div>
    );
}

export function Phase1Pre8Panel(props: Phase1StepPanelRoutesProps) {
  const { engagement, className, isClient, itemState, incorpDraftLabelOptions, getStateForEngagement } = props;
    const pre7Item = getItem('pre-7');
    const pre7State = engagement ? getStateForEngagement(engagement)['pre-7'] : undefined;
    const pre7Responses = pre7Item
      ? extractItemResponses(pre7Item, pre7State)
      : ({} as ChecklistItemResponses);
    const pre7Delivered = isDeliveredToClient(pre7State);
    const coreDraftDocs = incorpDraftDocLinksFromResponses(pre7Responses, incorpDraftLabelOptions);
    const clientVisibleDrafts = filterClientVisibleIncorpDrafts(
      pre7Responses,
      pre7State,
      incorpDraftLabelOptions,
    );
    const hasCoreDrafts = coreDraftDocs.length > 0;
    const hasClientVisibleDrafts = hasAnyClientVisibleIncorpDraft(
      pre7Responses,
      pre7State,
      incorpDraftLabelOptions,
    );
    const clientSubmitted = Boolean(itemState?.clientSubmittedAt?.trim());

    if (isClient) {
      return (
        <div className={className}>
          <PanelShell title="Document Execution">
            {hasClientVisibleDrafts ? (
              <>
                <p className="flex items-center gap-1.5 text-positive">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  Drafts ready: download, sign, notarise, upload.
                </p>
                <div className="space-y-1">
                  <p className="text-[10px] text-ink-faint">
                    Draft incorporation documents
                  </p>
                  <DraftDocLinksList
                    docs={clientVisibleDrafts}
                    engagementId={engagement?.id}
                    showIncorpDocxPreview={false}
                  />
                  {engagement?.id && clientVisibleDrafts.length > 1 && (
                    <IncorporationDraftsZipLink engagementId={engagement.id} className="mt-2" />
                  )}
                </div>
              </>
            ) : pre7Delivered && !hasCoreDrafts ? (
              <p>DIR-2, DIR-8, INC-9 or PAN files missing.</p>
            ) : (
              <p>Not shared yet</p>
            )}
            {clientSubmitted ? (
              <p className="flex items-center gap-1.5 text-positive">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Signed documents submitted — your engagement team is reviewing.
              </p>
            ) : hasClientVisibleDrafts ? (
              <p className="flex items-center gap-1.5 text-ink-faint">
                <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Download, sign, notarize, and upload executed copies below.
              </p>
            ) : null}
          </PanelShell>
        </div>
      );
    }

    return (
      <div className={cn('space-y-3', className)}>
        {engagement?.id && hasCoreDrafts && (
          <IncorporationDocsBulkShareBar
            engagementId={engagement.id}
            responses={pre7Responses}
            pre7State={pre7State}
            labelOptions={incorpDraftLabelOptions}
          />
        )}
        <PanelShell title="Document Execution">
          {hasClientVisibleDrafts ? (
            <>
              <div className="space-y-1">
                <p className="text-[10px] text-ink-faint">
                  Shared draft documents (from Step 2)
                </p>
                {engagement?.id ? (
                  <Pre8DeliveredDraftDocsPanel
                    engagementId={engagement.id}
                    pre7Responses={pre7Responses}
                    labelOptions={incorpDraftLabelOptions}
                  />
                ) : null}
              </div>
            </>
          ) : hasCoreDrafts ? (
            <p className="flex items-center gap-1.5 text-ink-faint">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {coreDraftDocs.length} draft document{coreDraftDocs.length === 1 ? '' : 's'} generated
              on Step 2 — use <strong>Share with client</strong> on Pre-7 before they appear here.
            </p>
          ) : (
            <p>
              Generate DIR-2, DIR-8, INC-9, and PAN drafts on{' '}
              <strong>Phase 2 Step 2 (Pre-7)</strong>, then share with the client. Signed uploads
              are collected on this step.
            </p>
          )}
        </PanelShell>
      </div>
    );
}

export function Phase1Pre9Panel(props: Phase1StepPanelRoutesProps) {
  const { className, isClient, itemState } = props;
  const clientSubmitted = Boolean(itemState?.clientSubmittedAt?.trim());
  const confirmation = props.responses.spicePartBConfirmation?.trim();

  if (isClient) {
    return (
      <div className={className}>
        <PanelShell title="SPICe+ Confirmation">
          {clientSubmitted ? (
            <>
              <p className="flex items-center gap-1.5 text-positive">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Your Spice Part B confirmation has been submitted.
              </p>
              {confirmation === 'changes-recommended' && (
                <p className="text-ink-faint">
                  Changes requested; your lead updates before filing.
                </p>
              )}
              {confirmation === 'confirmed' && (
                <p className="text-ink-faint">
                  You confirmed the application — your project lead will proceed to MCA filing.
                </p>
              )}
            </>
          ) : (
            <p>
              Review Part B with your lead, then confirm below.
            </p>
          )}
        </PanelShell>
      </div>
    );
  }

  return (
    <div className={className}>
      <PanelShell title="SPICe+ Confirmation">
        {clientSubmitted && (
          <p className="flex items-center gap-1.5 text-positive">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
            Client submitted their Spice Part B confirmation.
          </p>
        )}
      </PanelShell>
    </div>
  );
}

export function Phase1Pre10Panel(props: Phase1StepPanelRoutesProps) {
  const { className, isClient, deliveredToClient } = props;
  const filedNotes = props.responses.spicePartBAndAgileFiledNotes?.trim();

  if (isClient) {
    return (
      <div className={className}>
        <PanelShell title="SPICe+ Filing">
          {deliveredToClient && filedNotes ? (
            <>
              <p className="flex items-center gap-1.5 text-positive">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                SPICe+ Part B and AGILE-PRO-S have been filed with MCA.
              </p>
              <p className="text-ink-faint">{filedNotes}</p>
            </>
          ) : (
            <p>Not delivered yet</p>
          )}
        </PanelShell>
      </div>
    );
  }

  return null;
}

export function Phase1Pre11Panel(props: Phase1StepPanelRoutesProps) {
  const { className, isClient, deliveredToClient, responses } = props;
  const remarks = responses.mcaRemarksSummary?.trim();
  const clarification = responses.clarificationLetterUrl?.trim();
  const observedOn = responses.rocObservationReceivedOn?.trim();
  const resubmittedOn = responses.mcaResubmittedOn?.trim();
  const hasRemarks = Boolean(remarks || clarification || observedOn || resubmittedOn);

  if (isClient) {
    return (
      <div className={className}>
        <PanelShell title="MCA Remarks">
          {deliveredToClient && hasRemarks ? (
            <>
              <p className="flex items-center gap-1.5 text-positive">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Your project lead has addressed MCA remarks and resubmitted the application.
              </p>
              {remarks && <p className="text-ink-faint">{remarks}</p>}
              {(observedOn || resubmittedOn) && (
                <dl className="space-y-2">
                  {observedOn && (
                    <div>
                      <dt className="text-[10px] text-ink-faint">ROC observation received on</dt>
                      <dd>{formatPre1DateDisplay(observedOn) ?? observedOn}</dd>
                    </div>
                  )}
                  {resubmittedOn && (
                    <div>
                      <dt className="text-[10px] text-ink-faint">Resubmitted to MCA on</dt>
                      <dd>{formatPre1DateDisplay(resubmittedOn) ?? resubmittedOn}</dd>
                    </div>
                  )}
                </dl>
              )}
              {clarification && (
                <MilestoneFileDisplay storagePath={clarification} label="Clarification letter" />
              )}
            </>
          ) : deliveredToClient ? (
            <p className="flex items-center gap-1.5 text-positive">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
              MCA raised no remarks on the application.
            </p>
          ) : (
            <p>
              MCA remarks, if any, are answered by your lead.
            </p>
          )}
        </PanelShell>
      </div>
    );
  }

  return null;
}

export function Phase1Pre12Panel(props: Phase1StepPanelRoutesProps) {
  const { className, isClient, deliveredToClient, responses } = props;
  const cert = responses.certificateOfIncorporationFinalUrl?.trim();
  const cin = responses.cin?.trim();
  const pan = responses.pan?.trim();
  const tan = responses.tan?.trim();
  const pfCode = responses.pfCode?.trim();
  const esiCode = responses.esiCode?.trim();
  const companyName = responses.incorporatedCompanyName?.trim();
  const incorporationDate = responses.dateOfIncorporation?.trim();
  const panCard = responses.panCardFinalUrl?.trim();
  const tanCard = responses.tanCardFinalUrl?.trim();
  const hasDeliveredContent = deliveredToClient && (cert || cin || pan);

  if (isClient) {
    return (
      <div className={className}>
        <PanelShell title="Certificate of Incorporation">
          {hasDeliveredContent ? (
            <>
              <p className="flex items-center gap-1.5 text-positive">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Your company has been incorporated — MCA approval details are below.
              </p>
              <dl className="space-y-2">
                {companyName && (
                  <div>
                    <dt className="text-[10px] text-ink-faint">
                      Company name
                    </dt>
                    <dd className="text-ink font-medium">{companyName}</dd>
                  </div>
                )}
                {incorporationDate && (
                  <div>
                    <dt className="text-[10px] text-ink-faint">
                      Date of incorporation
                    </dt>
                    <dd>{formatPre1DateDisplay(incorporationDate) ?? incorporationDate}</dd>
                  </div>
                )}
                {cin && (
                  <div>
                    <dt className="text-[10px] text-ink-faint">
                      CIN
                    </dt>
                    <dd className="font-mono text-[11px]">{cin}</dd>
                  </div>
                )}
                {pan && (
                  <div>
                    <dt className="text-[10px] text-ink-faint">
                      PAN
                    </dt>
                    <dd className="font-mono text-[11px]">{pan}</dd>
                  </div>
                )}
                {tan && (
                  <div>
                    <dt className="text-[10px] text-ink-faint">
                      TAN
                    </dt>
                    <dd className="font-mono text-[11px]">{tan}</dd>
                  </div>
                )}
                {pfCode && (
                  <div>
                    <dt className="text-[10px] text-ink-faint">
                      PF Code
                    </dt>
                    <dd className="font-mono text-[11px]">{pfCode}</dd>
                  </div>
                )}
                {esiCode && (
                  <div>
                    <dt className="text-[10px] text-ink-faint">
                      ESI Code
                    </dt>
                    <dd className="font-mono text-[11px]">{esiCode}</dd>
                  </div>
                )}
                {(cert || panCard || tanCard) && (
                  <div>
                    <dt className="text-[10px] text-ink-faint mb-1">
                      Documents
                    </dt>
                    <dd className="space-y-1">
                      {cert && (
                        <MilestoneFileDisplay
                          storagePath={cert}
                          label="Certificate of Incorporation"
                        />
                      )}
                      {panCard && (
                        <MilestoneFileDisplay
                          storagePath={panCard}
                          label="PAN Card"
                        />
                      )}
                      {tanCard && (
                        <MilestoneFileDisplay
                          storagePath={tanCard}
                          label="TAN Card"
                        />
                      )}
                    </dd>
                  </div>
                )}
              </dl>
            </>
          ) : (
            <p>
              Certificate in about 14 to 15 working days.
            </p>
          )}
        </PanelShell>
      </div>
    );
  }

  return (
    <div className={className}>
      <PanelShell title="Certificate of Incorporation">
        <p>
          Enter CIN, PAN and TAN; upload the certificate and cards. <strong>Submit</strong> when ready — your manager&apos;s approval delivers it to the
          client.
        </p>
      </PanelShell>
    </div>
  );
}
