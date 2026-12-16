/**
 * Types shared by the run engine, the in-page portal scripts and the live browser service.
 *
 * Nothing here imports browser or Playwright APIs, so the engine, guards and heal ladder stay
 * testable in plain Node with a jsdom document.
 */

// ---------- recipes ----------

/** How a profile value is turned into the text the portal expects. */
export type RecipeTransform = 'none' | 'upper' | 'date' | 'amount' | 'yesNo' | 'nicDivision';

export type FieldControl = 'text' | 'select' | 'textarea' | 'radio';

export interface RecipeField {
  /**
   * The field's identity in the run: its profile key, plus `@slot` when the recipe reads the same
   * key into two blocks (Part B's subscriber-director DIN in blocks 6b and 7a).
   */
  key: string;
  /** The profile key path the value is read from, when it differs from `key` (a slotted field). */
  path?: string;
  /** The label the portal showed when the recipe was recorded. */
  label: string;
  /** AEM SOM expression, for example `guide[0].guide1[0].guideRootPanel[0].partA[0].proposedName1[0]`. */
  som?: string;
  /** CSS selector fallback for T0. */
  css?: string;
  /** Which match of `css` on the page (0-based); see `nth` in Suite's recipe schema. */
  nth?: number;
  /** The captured AEM field node id (or control id): the second T0 tier. */
  nodeId?: string;
  /** The input's `name` when the recipe was recorded. */
  name?: string;
  /** With `each`: only entries whose values pass are expanded (`true` present, `false` absent, a string equal). */
  where?: Record<string, boolean | string>;
  /** A dependent dropdown: poll for the wanted option (up to the recipe's `optionsMs`). */
  waitForOptions?: boolean;
  /** The portal looks other fields up after this one (a PIN code): wait `afterPincodeMs` after it. */
  lookup?: boolean;
  control?: FieldControl;
  transform?: RecipeTransform;
  required?: boolean;
  /** The profile cannot supply it: the user answers it on the portal; the agent never types into it. */
  askUser?: boolean;
  note?: string;
  /**
   * A repeating template over this profile array (`directors`, `subscribers`). Its key holds
   * `[{i}]`; `{i}` (0-based) and `{n}` (1-based) in the key, SOM, CSS and label are replaced once per
   * entry by `expandRecipe` after the profile is loaded. An expanded field has no `each`.
   */
  each?: string;
  /**
   * G16: a missing or placeholder value leaves the field empty, highlighted "You fill this from the
   * client's records", and recorded on the run. Suite's default is `required`. A placeholder-looking
   * value is never typed into any field, whatever this says.
   */
  noPlaceholder?: boolean;
}

/** Actions the engine knows. A recipe cannot add a new kind. */
export type RecipeActionKind = 'safe' | 'human';
export type SafeActionRole = 'save' | 'check' | 'download' | 'next' | 'attach';

export interface RecipeAction {
  id: string;
  kind: RecipeActionKind;
  /** For `safe` actions: what the engine uses it for. */
  role?: SafeActionRole;
  label: string;
  css?: string;
  /** The button's visible text, when the recipe finds it by text. */
  text?: string;
  /** Text that appears in `resultCss` (or the page) when the action worked (a regular expression source). */
  expectText?: string;
  resultCss?: string;
}

export type GateKind = 'LOGIN' | 'CAPTCHA' | 'OTP' | 'DSC' | 'SUBMIT' | 'PAY' | 'EVC';

export interface RecipeGate {
  kind: GateKind;
  label: string;
  /** For SUBMIT and PAY: the button the overlay pulses with "You click this". Never clicked. */
  css?: string;
  text?: string;
}

export interface RecipePage {
  id: string;
  title: string;
  /** A glob on the page path (`*` any run, `?` one character); the engine fills only a matching page. */
  urlPattern: string;
  /** The same glob for the local mock portal, used instead of `urlPattern` on a mock host. */
  mockUrlPattern?: string;
  /** Selector that exists and is visible once the page (or wizard section) is ready. */
  readyCss?: string;
  /** A step only the person takes before this page can be filled (open a wizard section or sub-panel). */
  step?: string;
  /** Information pop-ups the agent may close first (guarded at the click). */
  closePopups?: string[];
  fields: RecipeField[];
}

/** Waits from the portal pack, in milliseconds. */
export interface RecipeWaits {
  readyMs: number;
  optionsMs: number;
  afterPincodeMs: number;
}

export interface Recipe {
  id: string;
  version: string;
  title: string;
  /** The portal pack the recipe runs on (informational; Suite already applied it). */
  pack?: string;
  waits?: RecipeWaits;
  pages: RecipePage[];
  actions: RecipeAction[];
  gates: RecipeGate[];
  /** CSS of the file input the signed PDF goes into. */
  attachCss?: string;
  expect: Array<{ kind: 'srn'; pattern: string }>;
}

/**
 * A recipe as delivered: Suite's JSON format, which
 * `src/portal-engine/recipes/normalize.ts` turns into `Recipe`, plus its Ed25519 signature (base64) and the id of
 * the key that made it. `src/portal-engine/engine/recipe.ts` checks both before anything else.
 */
export interface SignedRecipe {
  recipe: unknown;
  sig: string;
  alg?: string;
  keyId?: string;
}

// ---------- catalog ----------

export type TaskKind = 'portal-fill' | 'file-builder' | 'challan-prepare';

export interface CatalogSubAgent {
  id: string;
  name: string;
  /** Ready, Beta or Later (Suite's `status`). */
  status?: 'ready' | 'beta' | 'later';
  /** The portal pack the task runs on, when it has one. */
  pack?: string;
  kind?: TaskKind;
  gates?: string[];
  note?: string;
  /** Ids from the agent down to this task. */
  path?: string[];
  /** The checklist step the run advances; "Fix in Suite" opens it when no missing entry names one. */
  stepId?: string;
  /** Absent while the sub-agent is not built yet ("Coming soon"). */
  recipeId?: string;
  form?: string;
}

export interface CatalogAgent {
  id: string;
  name: string;
  subAgents: CatalogSubAgent[];
}

/** A node of the catalog tree: a group (agent or sub-agent) or a task. */
export type CatalogNode =
  | { type: 'group'; id: string; name: string; children: CatalogNode[] }
  | ({ type: 'task' } & CatalogSubAgent);

/** One portal pack as Suite reports it. */
export interface CatalogPack {
  id: string;
  title: string;
  legalStatus: 'mock-only' | 'cs-cleared';
  live: boolean;
  needsCsOpinionFirst?: boolean;
}

export interface Catalog {
  /** False until the CS opinion is recorded in Suite. The engine treats a missing value as false. */
  liveAllowed: boolean;
  /** Hosts a live run may use once `liveAllowed` is true. */
  liveHosts?: string[];
  agents: CatalogAgent[];
  /** The agents as a tree of any depth (agent → sub-agent → … → task). Built from `agents` when Suite sends none. */
  tree?: CatalogNode[];
  /** Each portal pack's legal status and live switch. */
  packs?: CatalogPack[];
  /** G18 kill switch: true stops every run at its start. */
  agentsDisabled?: boolean;
  /** G18: an engine below this version refuses to run (Suite's key name). */
  minEngineVersion?: string | null;
  /** G16: the firm's own emails and ten-digit phones, never typed into a client's field. */
  firmContacts?: { emails: string[]; phones: string[] };
}

// ---------- profile ----------

export interface ProfileMissing {
  key: string;
  label: string;
  stepId?: string;
  reason?: string;
}

/** The body of GET /api/engagements/:id/assist-profile. The profile is kept loose on purpose. */
export interface ProfileResult {
  schemaVersion: number;
  companyName: string;
  profile: Record<string, unknown>;
  missing: ProfileMissing[];
  notes?: Array<{ key: string; note: string }>;
}

export interface EngagementSummary {
  id: string;
  name: string;
  slug?: string;
}

// ---------- portal scan ----------

/** One form control on the portal page, as the scanner saw it. Never carries the control's value. */
export interface ScannedField {
  uid: string;
  tag: 'input' | 'select' | 'textarea' | 'radio';
  type: string;
  name: string;
  id: string;
  label: string;
  aria: string;
  placeholder: string;
  som: string | null;
  css: string;
  visible: boolean;
  section?: string;
  /** Select option or radio texts. Used to fill locally; never sent to the resolver. */
  options?: string[];
  /** Set when the guards refuse this control. */
  refused?: GuardRefusal | null;
}

export interface ScanResult {
  url: string;
  host: string;
  fields: ScannedField[];
  /** Recipe field key → uid of the control its SOM, CSS (nth match) or node id found (T0), or null. */
  probes: Record<string, string | null>;
  /**
   * Recipe field key → how many matches its CSS selector has on the page. A field whose selector
   * matches but not at its `nth` is another person's block that is not open (an Add/Edit sub-panel).
   */
  probeCounts?: Record<string, number>;
  /** True while any login control (user id, password, captcha, OTP) is visible. */
  loginVisible: boolean;
  hasGuideBridge: boolean;
}

/** Enough to find a control again after a reload. */
export interface FieldTarget {
  uid: string;
  som: string | null;
  css: string;
  name: string;
}

// ---------- guards ----------

export type GuardCode = 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6' | 'G7';

export interface GuardRefusal {
  code: GuardCode;
  reason: string;
}

// ---------- heal ladder ----------

export type HealTier = 'T0' | 'T1' | 'T2' | 'T3' | 'T4';

export interface ResolveCandidate {
  i: number;
  label: string;
  name?: string;
  aria?: string;
}

/** POST /api/assist/resolve. Labels and key names only. */
export interface ResolvePayload {
  fieldKey: string;
  fieldLabel: string;
  candidates: ResolveCandidate[];
}

export interface ResolveResponse {
  choice: number | null;
  tier: string;
  tokens: number;
  /** Model calls this answer cost (0 when Suite answered with its own rules). */
  aiCalls?: number;
}

/** POST /api/assist/patches. Labels only. */
export interface PatchProposal {
  recipeId: string;
  recipeVersion: string;
  fieldKey: string;
  sourceTier: 'T1' | 'T3' | 'T4';
  proposed: { som?: string; css?: string; label?: string };
  evidence: { fieldLabel?: string; chosenLabel?: string; note?: string };
  runId?: string;
}

// ---------- runs ----------

export const RUN_STATES = [
  'READY',
  'PULL_PROFILE',
  'WAIT_LOGIN',
  'FILL',
  'CHECK',
  'DOWNLOAD',
  'WAIT_DSC',
  'ATTACH',
  'RECHECK',
  'WAIT_SUBMIT_PAY',
  'READ_SRN',
  'WRITE_BACK',
  'DONE',
  'FAILED',
  'CANCELLED',
] as const;
export type RunState = (typeof RUN_STATES)[number];

export type FieldStatus = 'pending' | 'planned' | 'filled' | 'refused' | 'missing' | 'placeholder' | 'failed' | 'user';

export interface FieldOutcome {
  key: string;
  label: string;
  status: FieldStatus;
  tier?: HealTier;
  target?: FieldTarget;
  /** Shown in the confirm table only; held in the browser and never sent to Suite or the AI. */
  value?: string;
  /** G16: left empty for the user to fill from the client's records, and why (sent to Suite as key + reason). */
  blank?: 'missing' | 'empty' | 'placeholder' | 'firm_contact';
  foundLabel?: string;
  via?: 'guideBridge' | 'dom';
  note?: string;
}

export type WaitInfo =
  | { kind: 'login' }
  | { kind: 'confirm' }
  | { kind: 'teach'; fieldKey: string; label: string }
  | { kind: 'check_failed'; message: string; role: 'check' | 'recheck' }
  | { kind: 'dsc' }
  | { kind: 'submit_pay' }
  /** G17: the Submit card waits until Suite reports the certifier's checks for this run. */
  | { kind: 'certifier' }
  /** G18: Suite's kill switch, or this engine is older than Suite's minimum. */
  | { kind: 'disabled'; message: string }
  | { kind: 'live_blocked'; host: string }
  | { kind: 'wrong_page'; page: string; path: string }
  /** The page's ready element is not visible yet: a wizard section or sub-panel the person opens. */
  | { kind: 'human_step'; page: string; text: string }
  | { kind: 'suite_error'; message: string };

export interface LogEntry {
  t: number;
  kind: 'transition' | 'fill' | 'refusal' | 'heal' | 'gate' | 'ai' | 'suite' | 'info' | 'error';
  text: string;
}

export interface HealRecord {
  fieldKey: string;
  tier: HealTier;
  label: string;
}

export interface RefusalRecord {
  code: GuardCode;
  label: string;
  reason: string;
  t?: number;
}

export interface AttachedPdf {
  name: string;
  size: number;
  sha256: string;
}

/** A person who may hold a DSC for this filing, as the live session offers them at "Who signed?". */
export interface SignerChoice {
  /** What Suite gets: `director:<entry id>`, `subscriber:<n>` or `professional:self`. */
  ref: string;
  /** The name, for the live session's screen only (it comes from the profile and is never sent to Suite). */
  label: string;
}

/** The run's evidence log (G14). Labels and ids only; Suite adds the IP it sees. */
export interface RunEvidence {
  /** "Which MCA login are you using?": a user id or email label, never a password. */
  mcaLoginLabel?: string;
  installId?: string;
  userAgent?: string;
  engineVersion?: string;
  /** Signer refs chosen at the DSC step. */
  dscSigners?: string[];
}

export interface Run {
  id: string;
  suiteRunId?: string;
  engagementId: string;
  engagementName?: string;
  agentId: string;
  subAgentId: string;
  recipeId: string;
  recipeVersion: string;
  /** Where the recipe came from: Suite's registry or the copy bundled with the engine. */
  recipeFrom?: 'suite' | 'bundled';
  portalTabId: number;
  portalHost: string;
  state: RunState;
  wait?: WaitInfo;
  page: number;
  /** FILL sub-step: build the plan, wait for the user's confirmation (G13), then write. */
  phase?: 'plan' | 'confirm' | 'write';
  fields: FieldOutcome[];
  heals: HealRecord[];
  refusals: RefusalRecord[];
  aiCalls: number;
  aiTokens: number;
  srn?: string;
  pdf?: AttachedPdf;
  error?: string;
  evidence?: RunEvidence;
  /** Who may have signed, built from the profile at PULL_PROFILE (names stay in the browser). */
  signerChoices?: SignerChoice[];
  /** G17: the certifier's checks as Suite reported them; the Submit card waits for this. */
  attestation?: { certifierName?: string; at?: string };
  log: LogEntry[];
  startedAt: number;
  updatedAt: number;
}
