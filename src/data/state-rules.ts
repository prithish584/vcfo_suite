import type { StateCode } from '@/data/labour-registers/types';
import { stateByCode, statesForPicker } from '@/data/labour-registers/states';

/**
 * STATE RULES — which state-wise laws reach a branch, per state (Branches, Dec 2026).
 *
 * Professional tax, labour welfare fund and the Shops and Establishments Acts are state laws, so
 * a client with a branch in a second state may owe a second registration and a second set of
 * filings there. GST is per state too: a branch in a new state needs its own GSTIN, while a second
 * place in a state already registered is added to the GSTIN it has.
 *
 * The state list is the one the labour registers use (`src/data/labour-registers/states.ts`), so
 * the two pickers cannot disagree. Jammu and Kashmir and Ladakh share one entry there, so they
 * share one here too, with both GST state codes.
 *
 * Every row carries `checkBeforeGoLive`. The values are the firm's working list, written down in
 * December 2026 from memory of each state's Act and not yet checked line by line against the
 * state's own site. A manager must check a state before a client in it relies on the generated
 * calendar. The Scope tab can always switch a filing on or off for one state, whatever this says.
 */
export interface StateRule {
  code: StateCode;
  name: string;
  /** The first two digits of a GSTIN registered in the state. */
  gstCodes: readonly string[];
  /** Whether the state levies professional tax on salaries. */
  pt: boolean;
  /** The day of the next month a monthly PT return falls due, where the state files monthly. */
  ptDueDay: number | null;
  /** Whether the state runs a labour welfare fund that employers pay into. */
  lwf: boolean;
  /** How often the welfare fund is paid, in words, for the page. The catalogue generates it yearly. */
  lwfCycle: string | null;
  /** Whether the state has a Shops and Establishments Act that asks for a registration. */
  se: boolean;
  /** The day these values were written down. */
  lastChecked: string;
  /** True until a manager has checked the state's own Acts. */
  checkBeforeGoLive: boolean;
}

const CHECKED = '2026-12-16';

type Row = [gst: string[], pt: boolean, ptDay: number | null, lwf: boolean, lwfCycle: string | null];

const ROWS: Record<StateCode, Row> = {
  AN: [['35'], false, null, false, null],
  AP: [['37'], true, 10, true, 'yearly'],
  AR: [['12'], false, null, false, null],
  AS: [['18'], true, 28, false, null],
  BR: [['10'], true, null, false, null],
  CH: [['04'], false, null, true, 'monthly'],
  CG: [['22'], false, null, true, 'half-yearly'],
  DH: [['26'], false, null, false, null],
  DL: [['07'], false, null, true, 'half-yearly'],
  GA: [['30'], false, null, true, 'half-yearly'],
  GJ: [['24'], true, 15, true, 'half-yearly'],
  HP: [['02'], false, null, false, null],
  HR: [['06'], false, null, true, 'monthly'],
  JH: [['20'], true, null, false, null],
  JK: [['01', '38'], false, null, false, null],
  KA: [['29'], true, 20, true, 'yearly'],
  KL: [['32'], true, null, true, 'monthly'],
  LD: [['31'], false, null, false, null],
  MH: [['27'], true, 31, true, 'half-yearly'],
  MN: [['14'], true, null, false, null],
  ML: [['17'], true, null, false, null],
  MP: [['23'], true, 10, true, 'half-yearly'],
  MZ: [['15'], true, null, false, null],
  NL: [['13'], true, null, false, null],
  OD: [['21'], true, 10, true, 'half-yearly'],
  PB: [['03'], true, null, true, 'monthly'],
  PY: [['34'], true, null, false, null],
  RJ: [['08'], false, null, false, null],
  SK: [['11'], true, null, false, null],
  TG: [['36'], true, 10, true, 'yearly'],
  TN: [['33'], true, null, true, 'yearly'],
  TR: [['16'], true, null, false, null],
  UK: [['05'], false, null, false, null],
  UP: [['09'], false, null, false, null],
  WB: [['19'], true, 21, true, 'half-yearly'],
};

const RULES: StateRule[] = statesForPicker().map((s) => {
  const [gstCodes, pt, ptDueDay, lwf, lwfCycle] = ROWS[s.code];
  return { code: s.code, name: s.name, gstCodes, pt, ptDueDay, lwf, lwfCycle, se: true, lastChecked: CHECKED, checkBeforeGoLive: true };
});

const BY_CODE = new Map(RULES.map((r) => [r.code, r]));
const BY_GST = new Map(RULES.flatMap((r) => r.gstCodes.map((g) => [g, r] as const)));

/** Every state and union territory, in the labour registers' picker order. */
export function stateRules(): readonly StateRule[] {
  return RULES;
}

/** One state's rules by its code, or undefined for a code that is not on the list. */
export function stateRule(code: string | null | undefined): StateRule | undefined {
  return code ? BY_CODE.get(code.toUpperCase() as StateCode) : undefined;
}

/** A state's name by its code, or the code itself when it is not on the list. */
export function stateName(code: string): string {
  return stateByCode(code)?.name ?? code;
}

/** The state a GSTIN is registered in, from its first two digits. */
export function stateOfGstin(gstin: string | null | undefined): StateRule | undefined {
  const prefix = (gstin ?? '').trim().slice(0, 2);
  return BY_GST.get(prefix);
}
