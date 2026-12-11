"use client";

import { useEffect, useMemo, useReducer, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useApp } from "@/context/AppContext";
import type { Engagement } from "@/data/engagements";
import { CreateProjectFormView } from '@/components/admin/CreateProjectFormSections';
import { ChangeClientDialog } from '@/components/admin/ChangeClientDialog';
import { toastError, toastSuccess, toastEmailDispatch, errorMessage } from "@/lib/toast-errors";
import {
  companyNameSchema,
  emailSchema,
  clientPasswordSchema,
  companyTypeSchema,
  entityLegalFormSchema,
  subsidiaryLegalNameSchema,
  subsidiaryRegisteredAddressSchema,
  parentEntityNameSchema,
  parentEntityAddressSchema,
} from "@/lib/api/schemas";
import {
  createProjectReducer,
  passwordStrength,
  DEFAULT_CLIENT_TEMP_PASSWORD,
  loadCreateProjectDraft,
  saveCreateProjectDraft,
  clearCreateProjectDraft,
  stageRequiresSubsidiary,
  stageRequiresParentEntity,
  uniqueNonEmptyIds,
  reconcileSelectedIds,
  sameIdList,
  isPlaceholderTeamId,
  parentIndianRelationshipMissing,
  parentIndianRelationshipForSubmit,
  PARENT_INDIAN_RELATIONSHIP_REQUIRED_MESSAGE,
  incorporationDateMissing,
  startPointFieldsForSubmit,
  type CreateProjectState,
} from '@/components/admin/create-project-form-utils';
import { companyToFormFacts } from '@/lib/cin-lookup/prefill';
import { isValidCin } from '@/lib/cin-lookup/validate';
import type { NormalizedCompanyData } from '@/lib/cin-lookup/types';
import type { HeldRegistration } from '@/lib/projects/start-point';
import { isAdminOrManager, isFirmWideAdmin } from '@/lib/auth';
import { normalizeToE164 } from '@/lib/notify/phone';
import { prunedAnswers, type QuestionnaireAnswers } from '@/data/compliance-questionnaire';
import {
  addEngagementLeadInDb,
  listEngagementClientsFromDb,
  removeEngagementLeadInDb,
} from '@/lib/projects/project-admin-db';

export type CreateProjectFormProps = {
  onSuccess: (engagement: Engagement) => void;
  onCancel?: () => void;
  /** Called after successful create so parent can close dialog / reset */
  onCreated?: () => void;
  /** Present = the same form edits this project instead of creating one. */
  editEngagement?: Engagement;
};

type ManagerOption = { id: string; name: string; email: string };

function stateFromEngagement(eng: Engagement): CreateProjectState {
  return {
    companyName: eng.companyName ?? '',
    ownershipType: eng.ownershipType ?? 'subsidiary',
    companyType: (eng.companyType ?? 'domestic') as CreateProjectState['companyType'],
    // Legacy Indian-subsidiary rows are null here → "not yet chosen"; save requires a pick.
    parentIndianRelationship: eng.parentIndianRelationship ?? null,
    entityLegalForm: (eng.entityLegalForm ?? 'company') as CreateProjectState['entityLegalForm'],
    subsidiaryLegalName: eng.subsidiaryLegalName ?? '',
    subsidiaryRegisteredAddress: eng.subsidiaryRegisteredAddress ?? '',
    gstin: '',
    cin: '',
    parentEntityName: eng.parentEntityName ?? '',
    parentEntityAddress: eng.parentEntityAddress ?? '',
    clientContact: eng.clientDisplayName ?? '',
    clientPhone: '',
    clientWhatsappConsent: false,
    clientEmail: eng.clientEmail ?? '',
    clientPassword: DEFAULT_CLIENT_TEMP_PASSWORD,
    internIds:
      eng.leadIds && eng.leadIds.length > 0
        ? [...eng.leadIds]
        : eng.internId
          ? [eng.internId]
          : [],
    managerIds: eng.managerId ? [eng.managerId] : [],
    stage: (eng.stage ?? 'Pre-Incorporation') as CreateProjectState['stage'],
    // Editing changes the start point on the onboarding page, so these stay unsent.
    incorporationDate: eng.incorporationDate?.slice(0, 10) ?? '',
    trackFrom: '',
    registrations: [],
    health: (eng.health ?? 'on-track') as CreateProjectState['health'],
    questionnaire: eng.complianceQuestionnaire ?? {},
    submitting: false,
    showValidation: false,
    showPassword: false,
  };
}

function initialCreateProjectState(internIds: string[]): CreateProjectState {
  const base: CreateProjectState = {
    companyName: '',
    ownershipType: 'subsidiary',
    companyType: 'domestic',
    parentIndianRelationship: null,
    entityLegalForm: 'company',
    subsidiaryLegalName: '',
    subsidiaryRegisteredAddress: '',
    gstin: '',
    cin: '',
    parentEntityName: '',
    parentEntityAddress: '',
    clientContact: '',
    clientPhone: '',
    clientWhatsappConsent: false,
    clientEmail: '',
    clientPassword: DEFAULT_CLIENT_TEMP_PASSWORD,
    internIds,
    managerIds: [],
    stage: 'Pre-Incorporation',
    incorporationDate: '',
    trackFrom: '',
    registrations: [],
    health: 'on-track',
    questionnaire: {},
    submitting: false,
    showValidation: false,
    showPassword: false,
  };
  const draft = loadCreateProjectDraft();
  if (!draft) return base;
  return {
    ...base,
    ...draft,
    internIds: uniqueNonEmptyIds(draft.internIds).filter((id) => !isPlaceholderTeamId(id)),
    managerIds: uniqueNonEmptyIds(draft.managerIds),
    submitting: false,
    showValidation: false,
    showPassword: false,
  };
}

export function CreateProjectForm({
  onSuccess,
  onCancel,
  onCreated,
  editEngagement,
}: CreateProjectFormProps) {
  const { createProjectWithClient, updateEngagement, internOptions, internsLoading, teamMembers, user } = useApp();
  const isEdit = Boolean(editEngagement);
  const [changeClientOpen, setChangeClientOpen] = useState(false);
  const owners = internOptions.length ? internOptions : teamMembers;
  const defaultInternId = owners[0]?.id ?? '';
  const isFirmAdmin = isFirmWideAdmin(user?.role);
  const isManager = user?.role === 'manager';
  const canCreate = isAdminOrManager(user?.role);
  const selfManagerId = user?.id ?? '';

  const clientsQuery = useQuery({
    queryKey: ['engagement-clients', editEngagement?.id ?? 'none'],
    queryFn: () => listEngagementClientsFromDb(editEngagement?.id ?? ''),
    enabled: isEdit && Boolean(editEngagement?.id),
    staleTime: 60_000,
  });
  const existingClient =
    (clientsQuery.data ?? []).find((c) => c.memberRole === 'owner') ??
    (clientsQuery.data ?? [])[0] ??
    null;

  const managersQuery = useQuery({
    queryKey: ['admin-managers'],
    queryFn: async () => {
      const res = await fetch('/api/admin/managers');
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `http_${res.status}`);
      return (body.managers ?? []) as ManagerOption[];
    },
    enabled: canCreate,
    staleTime: 5 * 60_000,
  });

  const [state, dispatch] = useReducer(
    createProjectReducer,
    [],
    (ids: string[]) =>
      editEngagement ? stateFromEngagement(editEngagement) : initialCreateProjectState(ids),
  );

  const {
    companyName,
    ownershipType,
    companyType,
    parentIndianRelationship,
    entityLegalForm,
    subsidiaryLegalName,
    subsidiaryRegisteredAddress,
    gstin,
    cin,
    parentEntityName,
    parentEntityAddress,
    clientContact,
    clientPhone,
    clientWhatsappConsent,
    clientEmail,
    clientPassword,
    internIds,
    managerIds,
    stage,
    incorporationDate,
    trackFrom,
    registrations,
    questionnaire,
    submitting,
    showValidation,
    showPassword,
  } = state;

  useEffect(() => {
    if (!canCreate || isEdit) return;
    if (isManager && selfManagerId) {
      const next = uniqueNonEmptyIds([selfManagerId, ...managerIds]);
      if (!sameIdList(next, managerIds)) {
        dispatch({ type: 'patch', patch: { managerIds: next } });
      }
      return;
    }
    const available = (managersQuery.data ?? []).map((m) => m.id);
    if (!isFirmAdmin || available.length === 0) return;
    const next = reconcileSelectedIds(managerIds, available);
    if (!sameIdList(next, managerIds)) {
      dispatch({ type: 'patch', patch: { managerIds: next } });
    }
  }, [canCreate, isEdit, isFirmAdmin, isManager, selfManagerId, managersQuery.data, managerIds]);

  useEffect(() => {
    if (isEdit) return;
    const available = owners.map((o) => o.id).filter(Boolean);
    if (available.length === 0 && internIds.length === 0) return;
    const next = reconcileSelectedIds(internIds, available);
    if (!sameIdList(next, internIds)) {
      dispatch({ type: 'patch', patch: { internIds: next } });
    }
  }, [isEdit, owners, internIds]);

  const emailValid = isEdit || emailSchema.safeParse(clientEmail).success;
  const passwordValid = isEdit || clientPasswordSchema.safeParse(clientPassword).success;
  const companyValid = companyNameSchema.safeParse(companyName).success;
  const companyTypeValid = companyTypeSchema.safeParse(companyType).success;
  const entityLegalFormValid = entityLegalFormSchema.safeParse(entityLegalForm).success;
  const independent = ownershipType === 'independent';
  const parentRoleValid = !parentIndianRelationshipMissing({
    ownershipType,
    companyType,
    parentIndianRelationship,
  });
  const needsSubsidiary = stageRequiresSubsidiary(stage, ownershipType);
  const subsidiaryNameValid = !needsSubsidiary
    ? true
    : subsidiaryLegalNameSchema.safeParse(subsidiaryLegalName).success;
  const subsidiaryAddressValid = !needsSubsidiary
    ? true
    : subsidiaryRegisteredAddressSchema.safeParse(subsidiaryRegisteredAddress).success;
  const needsParent = stageRequiresParentEntity(stage, ownershipType);
  const parentNameValid = !needsParent
    ? true
    : parentEntityNameSchema.safeParse(parentEntityName).success;
  const parentAddressValid = !needsParent
    ? true
    : parentEntityAddressSchema.safeParse(parentEntityAddress).success;
  // A Registration or Compliance start needs the date of incorporation (new projects only).
  const incorporationDateValid = isEdit || !incorporationDateMissing({ stage, incorporationDate });
  const leadsValid = internIds.some((id) => owners.some((o) => o.id === id));
  const managersValid = isFirmAdmin
    ? managerIds.some((id) => (managersQuery.data ?? []).some((m) => m.id === id))
    : Boolean(selfManagerId);
  const canSubmit =
    companyValid &&
    companyTypeValid &&
    parentRoleValid &&
    entityLegalFormValid &&
    subsidiaryNameValid &&
    subsidiaryAddressValid &&
    parentNameValid &&
    parentAddressValid &&
    incorporationDateValid &&
    emailValid &&
    passwordValid &&
    leadsValid &&
    managersValid &&
    canCreate &&
    !internsLoading;
  const pwStrength = passwordStrength(clientPassword);

  const fieldErrors = useMemo(
    () => ({
      companyName: !companyName.trim() ? 'Enter the project or GCC entity name for this setup.' : '',
      companyType: !companyTypeValid ? 'Select whether it is a foreign or Indian subsidiary.' : '',
      parentIndianRelationship: !parentRoleValid ? PARENT_INDIAN_RELATIONSHIP_REQUIRED_MESSAGE : '',
      subsidiaryLegalName: needsSubsidiary
        ? !subsidiaryLegalName.trim()
          ? 'Enter the subsidiary company’s full legal name.'
          : !subsidiaryNameValid
            ? 'Legal name must be 240 characters or fewer.'
            : ''
        : '',
      subsidiaryRegisteredAddress: needsSubsidiary
        ? !subsidiaryRegisteredAddress.trim()
          ? 'Enter the subsidiary company’s registered address.'
          : !subsidiaryAddressValid
            ? 'Address must be 2,000 characters or fewer.'
            : ''
        : '',
      parentEntityName: needsParent
        ? !parentEntityName.trim()
          ? 'Enter the parent entity’s full legal name.'
          : !parentNameValid
            ? 'Legal name must be 240 characters or fewer.'
            : ''
        : '',
      parentEntityAddress: needsParent
        ? !parentEntityAddress.trim()
          ? 'Enter the parent entity’s registered address.'
          : !parentAddressValid
            ? 'Address must be 2,000 characters or fewer.'
            : ''
        : '',
      incorporationDate: incorporationDateValid ? '' : 'Enter the date of incorporation.',
      clientEmail: isEdit
        ? ''
        : !clientEmail.trim()
          ? 'Client portal email is required.'
          : !emailValid
            ? 'Use a valid work email (e.g. founder@company.in).'
            : '',
      clientPassword: isEdit
        ? ''
        : !clientPassword
          ? 'Set the client’s initial portal password.'
          : !passwordValid
            ? 'Use at least 8 characters.'
            : '',
      internId:
        !owners.length && !internsLoading
          ? 'No project leads available. Add a project lead in People first.'
          : !leadsValid
            ? 'Assign at least one project lead.'
            : '',
      managerId:
        isFirmAdmin &&
        !managerIds.some((id) => (managersQuery.data ?? []).some((m) => m.id === id))
          ? managersQuery.isLoading
            ? 'Loading project managers…'
            : 'Assign at least one project manager.'
          : '',
    }),
    [
      isEdit,
      companyName,
      companyTypeValid,
      parentRoleValid,
      needsSubsidiary,
      subsidiaryLegalName,
      subsidiaryNameValid,
      subsidiaryRegisteredAddress,
      subsidiaryAddressValid,
      needsParent,
      parentEntityName,
      parentNameValid,
      parentEntityAddress,
      parentAddressValid,
      incorporationDateValid,
      clientEmail,
      emailValid,
      clientPassword,
      passwordValid,
      isFirmAdmin,
      managerIds,
      managersQuery.data,
      managersQuery.isLoading,
      leadsValid,
      owners,
      internsLoading,
    ],
  );

  const fieldError = (key: keyof typeof fieldErrors) => (showValidation ? fieldErrors[key] : '');

  const setCompanyName = (value: string) => dispatch({ type: 'patch', patch: { companyName: value } });
  // Clearing the Indian parent's role on Foreign / Standalone lives in the reducer.
  const setCompanyType = (value: typeof companyType) =>
    dispatch({ type: 'patch', patch: { companyType: value } });
  const setParentIndianRelationship = (value: NonNullable<typeof parentIndianRelationship>) =>
    dispatch({ type: 'patch', patch: { parentIndianRelationship: value } });
  // A standalone company has no overseas parent: origin snaps to domestic.
  const setOwnershipType = (value: typeof ownershipType) =>
    dispatch({
      type: 'patch',
      patch: { ownershipType: value, ...(value === 'independent' ? { companyType: 'domestic' } : {}) },
    });
  const setEntityLegalForm = (value: typeof entityLegalForm) =>
    dispatch({ type: 'patch', patch: { entityLegalForm: value } });
  const setSubsidiaryLegalName = (value: string) =>
    dispatch({ type: 'patch', patch: { subsidiaryLegalName: value } });
  const setSubsidiaryRegisteredAddress = (value: string) =>
    dispatch({ type: 'patch', patch: { subsidiaryRegisteredAddress: value } });
  const setGstin = (value: string) => dispatch({ type: 'patch', patch: { gstin: value.toUpperCase() } });
  const setCin = (value: string) => dispatch({ type: 'patch', patch: { cin: value.toUpperCase() } });
  /** The CIN was found on MCA: fill every field the record answers in one patch. */
  const onCompanyFound = (data: NormalizedCompanyData) =>
    dispatch({ type: 'patch', patch: companyToFormFacts(data, { stage }) });
  const setParentEntityName = (value: string) =>
    dispatch({ type: 'patch', patch: { parentEntityName: value } });
  const setParentEntityAddress = (value: string) =>
    dispatch({ type: 'patch', patch: { parentEntityAddress: value } });
  const setClientContact = (value: string) =>
    dispatch({ type: 'patch', patch: { clientContact: value } });
  const setClientPhone = (value: string) =>
    dispatch({ type: 'patch', patch: { clientPhone: value } });
  const setClientWhatsappConsent = (value: boolean) =>
    dispatch({ type: 'patch', patch: { clientWhatsappConsent: value } });
  const setClientEmail = (value: string) => dispatch({ type: 'patch', patch: { clientEmail: value } });
  const setClientPassword = (value: string) =>
    dispatch({ type: 'patch', patch: { clientPassword: value } });
  /** Keep selected ids unique; allow a single trailing empty slot while picking. */
  const setInternIds = (value: string[]) => {
    const selected = uniqueNonEmptyIds(value);
    const hasEmptySlot = value.some((id) => !id.trim());
    dispatch({
      type: 'patch',
      patch: { internIds: hasEmptySlot ? [...selected, ''] : selected },
    });
  };
  const setManagerIds = (value: string[]) => {
    const next = uniqueNonEmptyIds(value);
    dispatch({
      type: 'patch',
      patch: {
        managerIds:
          isManager && selfManagerId
            ? uniqueNonEmptyIds([selfManagerId, ...next.filter((id) => id !== selfManagerId)])
            : next,
      },
    });
  };
  const setStage = (value: typeof stage) => dispatch({ type: 'patch', patch: { stage: value } });
  const setIncorporationDate = (value: string) => dispatch({ type: 'patch', patch: { incorporationDate: value } });
  const setTrackFrom = (value: string) => dispatch({ type: 'patch', patch: { trackFrom: value } });
  const setRegistrations = (value: HeldRegistration[]) => dispatch({ type: 'patch', patch: { registrations: value } });
  const setQuestionnaire = (value: QuestionnaireAnswers) =>
    dispatch({ type: 'patch', patch: { questionnaire: value } });
  const setShowPassword = (value: boolean) => dispatch({ type: 'patch', patch: { showPassword: value } });

  const defaultManagerIdsAfterReset = () => {
    if (isManager && selfManagerId) return [selfManagerId];
    if (isFirmAdmin && managerIds[0]) return [managerIds[0]];
    return [];
  };

  const submit = async () => {
    dispatch({ type: 'patch', patch: { showValidation: true } });
    const name = companyName.trim();
    const email = clientEmail.trim();
    if (!canSubmit) return;
    dispatch({ type: 'patch', patch: { submitting: true } });
    try {
      const cleanInternIds = uniqueNonEmptyIds(internIds).filter((id) =>
        owners.some((o) => o.id === id),
      );

      if (isEdit && editEngagement) {
        const needsSub = stageRequiresSubsidiary(stage, ownershipType);
        const managerChanged =
          isFirmAdmin && (editEngagement.managerId ?? '') !== (uniqueNonEmptyIds(managerIds)[0] ?? '');
        const updated = await updateEngagement(editEngagement.id, {
          companyName: name,
          ownershipType,
          companyType: independent ? 'domestic' : companyType,
          parentIndianRelationship: parentIndianRelationshipForSubmit(state),
          entityLegalForm,
          subsidiaryLegalName: needsSub ? subsidiaryLegalName.trim() : null,
          subsidiaryRegisteredAddress: needsSub ? subsidiaryRegisteredAddress.trim() : null,
          // Standalone companies have no parent; leave any stored value alone.
          ...(needsParent
            ? {
                parentEntityName: parentEntityName.trim(),
                parentEntityAddress: parentEntityAddress.trim(),
              }
            : {}),
          clientName: clientContact.trim() || null,
          stage,
          ...(cleanInternIds[0] ? { internId: cleanInternIds[0] } : {}),
          ...(managerChanged ? { managerId: uniqueNonEmptyIds(managerIds)[0] ?? null } : {}),
          complianceQuestionnaire: prunedAnswers(questionnaire) as Record<
            string,
            boolean | number | string
          >,
        });

        // Delivery team diff — adds first so the project never drops to zero leads.
        const before = new Set(
          editEngagement.leadIds?.length
            ? editEngagement.leadIds
            : editEngagement.internId
              ? [editEngagement.internId]
              : [],
        );
        const after = new Set(cleanInternIds);
        for (const id of after) {
          if (!before.has(id)) await addEngagementLeadInDb(editEngagement.id, id);
        }
        for (const id of before) {
          if (!after.has(id)) {
            await removeEngagementLeadInDb(editEngagement.id, id).catch(() => undefined);
          }
        }

        toastSuccess('Project updated', name);
        onCreated?.();
        onSuccess(updated ?? editEngagement);
        return;
      }
      const managerRoster = managersQuery.data ?? [];
      const cleanManagerIds = uniqueNonEmptyIds(
        isManager && selfManagerId ? [selfManagerId, ...managerIds] : managerIds,
      ).filter((id) =>
        isManager && id === selfManagerId
          ? true
          : managerRoster.length === 0
            ? Boolean(id)
            : managerRoster.some((m) => m.id === id),
      );
      // Registration or Compliance start (an existing company): the start point, the date of
      // incorporation, the track-from month and the registrations held. Spread from a variable
      // because `CreateProjectInput` does not list these fields yet; the client sends the whole input.
      const startPointFields = startPointFieldsForSubmit(state);
      const result = await createProjectWithClient({
        ...startPointFields,
        companyName: name,
        ownershipType,
        companyType: independent ? 'domestic' : companyType,
        parentIndianRelationship: parentIndianRelationshipForSubmit(state),
        entityLegalForm,
        subsidiaryLegalName: needsSubsidiary ? subsidiaryLegalName.trim() : undefined,
        subsidiaryRegisteredAddress: needsSubsidiary
          ? subsidiaryRegisteredAddress.trim()
          : undefined,
        // Only well-formed numbers are sent; a half-typed one is left out rather than failing the create.
        gstin: needsSubsidiary && /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(gstin.trim()) ? gstin.trim() : undefined,
        // Any existing company (a later start), standalone or subsidiary, keeps its CIN.
        cin: startPointFields.startPoint && isValidCin(cin) ? cin.trim().toUpperCase() : undefined,
        ...(needsParent
          ? {
              parentEntityName: parentEntityName.trim(),
              parentEntityAddress: parentEntityAddress.trim(),
            }
          : {}),
        clientEmail: email,
        clientPassword,
        clientName: clientContact.trim() || undefined,
        // Normalised here so the API only ever sees E.164; an unparseable
        // number is dropped rather than guessed at.
        ...(normalizeToE164(clientPhone)
          ? { clientPhoneE164: normalizeToE164(clientPhone) as string }
          : {}),
        clientWhatsappConsent: clientWhatsappConsent && Boolean(normalizeToE164(clientPhone)),
        internIds: cleanInternIds,
        internId: cleanInternIds[0],
        managerIds: cleanManagerIds.length ? cleanManagerIds : undefined,
        managerId: cleanManagerIds[0],
        stage,
        health: 'on-track',
        complianceQuestionnaire: prunedAnswers(questionnaire) as Record<
          string,
          boolean | number | string
        >,
      });
      const { engagement } = result;
      toastSuccess(
        'GCC setup project created',
        `${name} is ready. ${email} can sign in to the client portal.`,
      );
      toastEmailDispatch(
        result.email ??
          (result.emailSent
            ? {
                attempted: 1,
                sent: [email],
                skipped: [],
                failed: [],
                subjects: [`Welcome to VCFO Suite — ${name}`],
              }
            : result.emailSkipped
              ? {
                  attempted: 1,
                  sent: [],
                  skipped: [email],
                  failed: [],
                  subjects: [`Welcome to VCFO Suite — ${name}`],
                }
              : result.emailError
                ? {
                    attempted: 1,
                    sent: [],
                    skipped: [],
                    failed: [email],
                    subjects: [`Welcome to VCFO Suite — ${name}`],
                  }
                : undefined),
        { companyName: name, engagementId: engagement.id, href: '#' },
      );
      dispatch({
        type: 'reset',
        internIds: defaultInternId ? [defaultInternId] : [],
        managerIds: defaultManagerIdsAfterReset(),
      });
      clearCreateProjectDraft();
      onCreated?.();
      onSuccess(engagement);
    } catch (err) {
      toastError("Couldn't create project", errorMessage(err, 'Check the fields and try again.'));
    } finally {
      dispatch({ type: 'patch', patch: { submitting: false } });
    }
  };

  /**
   * Autosave (owner, 10 Nov: "Save as draft" removed). A new project's answers
   * are kept in this browser a moment after each change, so a reload or a
   * closed tab resumes where the person stopped. An untouched form saves nothing,
   * so the reset after Create or Discard does not bring an empty draft back.
   */
  const [draftSaved, setDraftSaved] = useState(false);
  useEffect(() => {
    if (isEdit || state.submitting) return;
    const touched = [state.companyName, state.clientContact, state.clientEmail, state.parentEntityName].some((v) =>
      v.trim(),
    );
    if (!touched) return;
    const timer = window.setTimeout(() => {
      saveCreateProjectDraft(state);
      setDraftSaved(true);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [isEdit, state]);

  const discard = () => {
    if (isEdit) {
      onCancel?.();
      return;
    }
    clearCreateProjectDraft();
    dispatch({
      type: 'reset',
      internIds: defaultInternId ? [defaultInternId] : [],
      managerIds: defaultManagerIdsAfterReset(),
    });
    onCancel?.();
  };

  const viewProps = {
    onCancel: discard,
    submitting,
    companyName,
    setCompanyName,
    ownershipType,
    setOwnershipType,
    companyType,
    setCompanyType,
    parentIndianRelationship,
    setParentIndianRelationship,
    entityLegalForm,
    setEntityLegalForm,
    subsidiaryLegalName,
    setSubsidiaryLegalName,
    subsidiaryRegisteredAddress,
    setSubsidiaryRegisteredAddress,
    gstin,
    setGstin,
    cin,
    setCin,
    onCompanyFound,
    parentEntityName,
    setParentEntityName,
    parentEntityAddress,
    setParentEntityAddress,
    clientContact,
    setClientContact,
    clientPhone,
    setClientPhone,
    clientWhatsappConsent,
    setClientWhatsappConsent,
    clientEmail,
    setClientEmail,
    clientPassword,
    setClientPassword,
    internIds,
    setInternIds,
    managerIds,
    setManagerIds,
    lockFirstManager: isManager,
    selfManagerId,
    showManagerPicker: isFirmAdmin || isManager,
    managers: managersQuery.data ?? [],
    managersLoading: managersQuery.isLoading,
    stage,
    setStage,
    incorporationDate,
    setIncorporationDate,
    trackFrom,
    setTrackFrom,
    registrations,
    setRegistrations,
    questionnaire,
    setQuestionnaire,
    showPassword,
    setShowPassword,
    owners,
    internsLoading,
    fieldError,
    pwStrength,
    submit,
    draftSaved,
    companyTypeValid,
    canSubmit,
    editMode: isEdit,
    existingClientEmail: existingClient?.email ?? editEngagement?.clientEmail ?? '',
    onChangeClientEmail: () => setChangeClientOpen(true),
    canChangeClientEmail: isEdit && (isFirmAdmin || isManager),
    changeClientNeedsApproval: !isFirmAdmin,
  };
  return (
    <>
      <CreateProjectFormView {...viewProps} />
      {isEdit && editEngagement ? (
        <ChangeClientDialog
          engagement={editEngagement}
          open={changeClientOpen}
          onOpenChange={setChangeClientOpen}
          mode={isFirmAdmin ? 'direct' : 'request'}
          onDone={() => {
            void clientsQuery.refetch();
          }}
        />
      ) : null}
    </>
  );
}
