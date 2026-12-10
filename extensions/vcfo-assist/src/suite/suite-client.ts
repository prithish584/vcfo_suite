/**
 * SUITE CLIENT — every VCFO Suite API call the extension makes, in one place.
 *
 * The calls do not leave the extension directly. Each one is a same-origin `fetch` run inside an
 * open, signed-in VCFO Suite tab (`TabFetch`, implemented in `./tab-fetch.ts` with
 * `chrome.scripting.executeScript`), so the Auth.js session cookie is sent normally and Suite
 * needs no CORS headers, no OPTIONS handler and no token (docs/specs/assist-profile/06-no-cors.md).
 *
 * The paths and response shapes follow docs/specs/vcfo-assist-agents/API.md.
 */
import type { AttestationStatus, ResolveContext, RunCreate, RunUpdate, SuitePort } from '../engine/ports';
import type { Catalog, CatalogNode, CatalogPack, CatalogSubAgent, EngagementSummary, PatchProposal, ProfileResult, ResolvePayload, ResolveResponse, SignedRecipe } from '../shared/types';

export const DEFAULT_SUITE_ORIGINS: readonly string[] = ['http://localhost:3000', 'https://vcfosuite.com'];

const enc = encodeURIComponent;

export const SUITE_PATHS = {
  engagements: () => '/api/engagements',
  catalog: () => '/api/assist/catalog',
  recipe: (id: string) => `/api/assist/recipes/${enc(id)}`,
  resolve: () => '/api/assist/resolve',
  patches: () => '/api/assist/patches',
  profile: (engagementId: string) => `/api/engagements/${enc(engagementId)}/assist-profile`,
  runs: (engagementId: string) => `/api/engagements/${enc(engagementId)}/assist-runs`,
  run: (engagementId: string, runId: string) => `/api/engagements/${enc(engagementId)}/assist-runs/${enc(runId)}`,
  /**
   * Where "Fix in Suite" opens: Suite redirects to the engagement's checklist step in the shell the
   * signed-in role can open (lead, manager or admin), or to the engagement page without a step.
   */
  fixInSuite: (engagementId: string, stepId?: string) =>
    engagementId ? `/api/assist/step-link/${enc(engagementId)}${stepId ? `?step=${enc(stepId)}` : ''}` : '/',
  /** "Open in Suite" while waiting for the certifier (G17): Suite redirects to that run on the Assist runs page. */
  certifierLink: (engagementId: string, runId: string) => `/api/assist/step-link/${enc(engagementId)}?run=${enc(runId)}`,
};

export interface TabFetchResult {
  status: number;
  json: unknown;
}

/** Runs `fetch(path, …)` inside a Suite tab. Throws when no Suite tab is open. */
export type TabFetch = (path: string, init: { method: string; body?: unknown }) => Promise<TabFetchResult>;

export class SuiteError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** The catalog used when Suite has no catalog route yet. Live use stays off. */
export const DEFAULT_CATALOG: Catalog = {
  liveAllowed: false,
  agents: [
    {
      id: 'incorporation',
      name: 'Incorporation',
      subAgents: [
        { id: 'spice-a', name: 'SPICe+ Part A (name reservation)', recipeId: 'spice-a', form: 'SPICe+ Part A' },
        { id: 'spice-b', name: 'SPICe+ Part B (incorporation form)', recipeId: 'spice-b', form: 'SPICe+ Part B' },
        { id: 'agile-pro-s', name: 'AGILE-PRO-S', form: 'AGILE-PRO-S' },
      ],
    },
    { id: 'post-incorporation', name: 'Post-incorporation', subAgents: [{ id: 'inc-20a', name: 'INC-20A (commencement)', form: 'INC-20A' }] },
    { id: 'registration', name: 'Registration', subAgents: [{ id: 'gst-reg-01', name: 'GST REG-01', form: 'GST REG-01' }] },
    { id: 'compliance', name: 'Compliance', subAgents: [{ id: 'dir-3-kyc', name: 'DIR-3 KYC', form: 'DIR-3 KYC' }] },
  ],
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Drops undefined members, so a strict schema on the Suite side sees only real keys. */
function strip<T extends Record<string, unknown>>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function errorText(json: unknown, status: number): string {
  if (isObj(json) && typeof json.error === 'string') return `${json.error} (${status})`;
  return `HTTP ${status}`;
}

export function parseEngagements(json: unknown): EngagementSummary[] {
  const list = isObj(json) && Array.isArray(json.engagements) ? json.engagements : Array.isArray(json) ? json : [];
  return list
    .filter(isObj)
    .map((e) => ({
      id: String(e.id ?? ''),
      name: String(e.companyName ?? e.name ?? e.clientName ?? e.slug ?? e.id ?? ''),
      slug: typeof e.slug === 'string' ? e.slug : undefined,
    }))
    .filter((e) => e.id)
    .sort((a, b) => a.name.localeCompare(b.name));
}

const TASK_KINDS = new Set(['portal-fill', 'file-builder', 'challan-prepare']);
const STATUSES = new Set(['ready', 'beta', 'later']);

function parseTask(s: Record<string, unknown>): CatalogSubAgent {
  const title = String(s.title ?? s.name ?? s.id);
  const form = typeof s.form === 'string' ? s.form : undefined;
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  return {
    id: String(s.id),
    name: form && form !== title ? `${form} (${title.charAt(0).toLowerCase()}${title.slice(1)})` : title,
    form,
    recipeId: str(s.recipeId),
    stepId: str(s.stepId),
    status: STATUSES.has(String(s.status)) ? (s.status as CatalogSubAgent['status']) : undefined,
    pack: str(s.pack),
    kind: TASK_KINDS.has(String(s.kind)) ? (s.kind as CatalogSubAgent['kind']) : undefined,
    gates: Array.isArray(s.gates) ? s.gates.filter((g): g is string => typeof g === 'string') : undefined,
    note: str(s.note),
    path: Array.isArray(s.path) ? s.path.map(String) : undefined,
  };
}

/** No catalog nests deeper than this; a deeper node is dropped, never followed. */
export const MAX_TREE_DEPTH = 8;

function parseNode(n: unknown, depth: number): CatalogNode | null {
  if (!isObj(n) || depth > MAX_TREE_DEPTH) return null;
  if (n.type === 'group' && Array.isArray(n.children)) {
    return {
      type: 'group',
      id: String(n.id),
      name: String(n.title ?? n.name ?? n.id),
      children: n.children.map((c) => parseNode(c, depth + 1)).filter((c): c is CatalogNode => Boolean(c)),
    };
  }
  return { type: 'task', ...parseTask(n) };
}

/**
 * Suite's catalog: `{ liveEnabled, liveHosts, packs, tree, agents: [{ id, title, subAgents }] }`.
 * Anything but an explicit `true` keeps live use off. Suite's `mockHosts` is ignored on purpose:
 * the extension's own mock list cannot be widened by a server. Without a `tree` (an older Suite),
 * the panel builds one level from `agents`.
 */
export function parseCatalog(json: unknown): Catalog {
  const body = isObj(json) && isObj(json.catalog) ? json.catalog : json;
  if (!isObj(body) || !Array.isArray(body.agents)) return DEFAULT_CATALOG;
  const contacts = isObj(body.firmContacts) ? body.firmContacts : {};
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const agents = body.agents.filter(isObj).map((a) => ({
    id: String(a.id),
    name: String(a.title ?? a.name ?? a.id),
    subAgents: (Array.isArray(a.subAgents) ? a.subAgents : []).filter(isObj).map(parseTask),
  }));
  const tree = Array.isArray(body.tree) ? body.tree.map((n) => parseNode(n, 1)).filter((n): n is CatalogNode => Boolean(n)) : undefined;
  const packs: CatalogPack[] | undefined = Array.isArray(body.packs)
    ? body.packs.filter(isObj).map((p) => ({
        id: String(p.id),
        title: String(p.title ?? p.id),
        legalStatus: p.legalStatus === 'cs-cleared' ? 'cs-cleared' : 'mock-only',
        // A pack counts as live only when Suite says so and it is cleared.
        live: p.live === true && p.legalStatus === 'cs-cleared',
        needsCsOpinionFirst: p.needsCsOpinionFirst === true,
      }))
    : undefined;
  return {
    liveAllowed: body.liveEnabled === true || body.liveAllowed === true,
    liveHosts: Array.isArray(body.liveHosts) ? body.liveHosts.map(String) : undefined,
    // G18: any truthy value stops runs.
    extensionDisabled: Boolean(body.extensionDisabled),
    minExtensionVersion: typeof body.minExtensionVersion === 'string' ? body.minExtensionVersion : null,
    firmContacts: { emails: strings(contacts.emails).map((e) => e.toLowerCase()), phones: strings(contacts.phones).map((p) => p.replace(/\D/g, '').slice(-10)) },
    agents,
    tree,
    packs,
  };
}

export function parseSignedRecipe(json: unknown): SignedRecipe {
  if (isObj(json) && isObj(json.recipe) && typeof json.sig === 'string') {
    return {
      recipe: json.recipe,
      sig: json.sig,
      alg: typeof json.alg === 'string' ? json.alg : undefined,
      keyId: typeof json.keyId === 'string' ? json.keyId : undefined,
    };
  }
  throw new SuiteError('recipe response has no recipe and sig', 502);
}

export function parseProfile(json: unknown): ProfileResult {
  if (!isObj(json) || !isObj(json.profile)) throw new SuiteError('profile response has no profile', 502);
  return {
    schemaVersion: Number(json.schemaVersion ?? 0),
    companyName: String(json.companyName ?? ''),
    profile: json.profile as Record<string, unknown>,
    missing: Array.isArray(json.missing) ? (json.missing as ProfileResult['missing']) : [],
    notes: Array.isArray(json.notes) ? (json.notes as ProfileResult['notes']) : [],
  };
}

export function parseRunId(json: unknown): string | null {
  if (!isObj(json)) return null;
  if (typeof json.runId === 'string') return json.runId;
  if (typeof json.id === 'string') return json.id;
  if (isObj(json.run) && typeof json.run.id === 'string') return json.run.id;
  return null;
}

export function parseResolve(json: unknown): ResolveResponse {
  const body = isObj(json) ? json : {};
  return {
    choice: body.choice === null || typeof body.choice === 'number' ? (body.choice as number | null) : (body.choice as never),
    tier: String(body.tier ?? ''),
    tokens: Number(body.tokens ?? 0) || 0,
    aiCalls: typeof body.aiCalls === 'number' ? body.aiCalls : undefined,
  };
}

/** GET /api/engagements/:id/assist-runs/:runId → whether `run.attestation` is recorded (G17). */
export function parseAttestation(json: unknown): AttestationStatus {
  const run = isObj(json) && isObj(json.run) ? json.run : null;
  const att = run && isObj(run.attestation) ? run.attestation : null;
  if (!att || typeof att.id !== 'string') return { recorded: false };
  return {
    recorded: true,
    certifierName: typeof att.certifierName === 'string' ? att.certifierName : undefined,
    at: typeof att.createdAt === 'string' ? att.createdAt : undefined,
  };
}

export class SuiteClient implements SuitePort {
  constructor(private readonly fetchInTab: TabFetch) {}

  private async call(path: string, method = 'GET', body?: unknown): Promise<unknown> {
    const res = await this.fetchInTab(path, { method, body });
    if (res.status < 200 || res.status >= 300) throw new SuiteError(errorText(res.json, res.status), res.status);
    return res.json;
  }

  async engagements(): Promise<EngagementSummary[]> {
    return parseEngagements(await this.call(SUITE_PATHS.engagements()));
  }

  async catalog(): Promise<Catalog> {
    try {
      return parseCatalog(await this.call(SUITE_PATHS.catalog()));
    } catch (err) {
      // The catalog route may not exist yet. Only a 404 falls back; live use stays off either way.
      if (err instanceof SuiteError && err.status === 404) return DEFAULT_CATALOG;
      throw err;
    }
  }

  async recipe(id: string): Promise<SignedRecipe> {
    return parseSignedRecipe(await this.call(SUITE_PATHS.recipe(id)));
  }

  async profile(engagementId: string): Promise<ProfileResult> {
    return parseProfile(await this.call(SUITE_PATHS.profile(engagementId)));
  }

  async createRun(engagementId: string, body: RunCreate): Promise<{ runId: string } | null> {
    const { subAgent, portalHost, recipeVersion, fieldsTotal, state, mcaLoginLabel, device, extensionVersion } = body;
    const runId = parseRunId(
      await this.call(SUITE_PATHS.runs(engagementId), 'POST', strip({ subAgent, portalHost, recipeVersion, fieldsTotal, state, mcaLoginLabel, device, extensionVersion })),
    );
    return runId ? { runId } : null;
  }

  async updateRun(engagementId: string, runId: string, body: RunUpdate): Promise<void> {
    const { status, state, fieldsTotal, fieldsFilled, heals, refusals, srn, error, blanks, dscSigners } = body;
    await this.call(SUITE_PATHS.run(engagementId, runId), 'PATCH', strip({ status, state, fieldsTotal, fieldsFilled, heals, refusals, srn, error, blanks, dscSigners }));
  }

  async attestation(engagementId: string, runId: string): Promise<AttestationStatus> {
    return parseAttestation(await this.call(SUITE_PATHS.run(engagementId, runId)));
  }

  /** Labels and key names only: `payload` is built by `heal/payload.ts`, which never sees a value. */
  async resolve(payload: ResolvePayload, ctx: ResolveContext): Promise<ResolveResponse> {
    const { fieldKey, fieldLabel, candidates } = payload;
    const runId = ctx.runId && UUID.test(ctx.runId) ? ctx.runId : undefined;
    const body = strip({ fieldKey, fieldLabel, candidates, recipeId: ctx.recipeId, runId });
    return parseResolve(await this.call(SUITE_PATHS.resolve(), 'POST', body));
  }

  async proposePatch(patch: PatchProposal): Promise<void> {
    const { recipeId, recipeVersion, fieldKey, proposed, evidence, sourceTier, runId } = patch;
    const body = strip({
      recipeId,
      recipeVersion,
      fieldKey,
      proposed: strip({ som: proposed.som, css: proposed.css, label: proposed.label }),
      evidence: strip({ fieldLabel: evidence.fieldLabel, chosenLabel: evidence.chosenLabel, note: evidence.note }),
      sourceTier,
      runId: runId && UUID.test(runId) ? runId : undefined,
    });
    await this.call(SUITE_PATHS.patches(), 'POST', body);
  }
}
