import type { DraftMonthDto, SetupDto } from '@/lib/mis/wire';

/**
 * The five files the Upload data panel asks for, in the order to do them, and the rule that says
 * whether each is in. Pure, so the panel and its tests read the same list.
 */

export type FileKey = 'setup' | 'tb' | 'sales' | 'pay' | 'timesheet';
/** The two entomo files, which the server reads together. */
export type EntomoKey = 'pay' | 'timesheet';

export type FileDef = {
  key: FileKey;
  n: number;
  title: string;
  /** What the file gives, in one line. */
  gives: string;
  /** Where to get it. */
  from?: string;
  accept: string;
  /** The hidden file input's name for screen readers (and the tests). */
  inputLabel: string;
};

export const FILE_GROUPS: Array<{ label: string; files: FileDef[] }> = [
  {
    label: 'Once per client',
    files: [
      {
        key: 'setup',
        n: 1,
        title: 'MIS set-up workbook',
        gives: 'The client\'s existing MIS workbook with a "2. Mapping" sheet. Gives the P&L categories and which ledger goes where.',
        from: "the client's MIS team or SharePoint.",
        accept: '.xlsx',
        inputLabel: 'MIS set-up workbook file',
      },
    ],
  },
  {
    label: 'Every month · Accounts',
    files: [
      {
        key: 'tb',
        n: 2,
        title: 'Trial balance',
        gives: "The company's whole P&L and cash for the month. Needed for the Dashboard and Export.",
        from: 'Tally → Trial Balance → Alt+E Excel, or Zoho Books → Reports → Trial Balance → Export XLSX.',
        accept: '.xlsx,.xls,.csv,.zip',
        inputLabel: 'Trial balance file',
      },
      {
        key: 'sales',
        n: 3,
        title: 'Client revenue',
        gives: 'Revenue per client: the Zoho Books Profit and Loss per cost centre (one zip of all clients), the Tally Sales Register, or Zoho Sales by Customer.',
        accept: '.xlsx,.xls,.csv,.zip',
        inputLabel: 'Client revenue file',
      },
    ],
  },
  {
    label: 'Every month · entomo (salaries and hours)',
    files: [
      {
        key: 'pay',
        n: 4,
        title: 'Pay register',
        gives: "Each person's salary for the month.",
        from: 'entomo → Payroll → Pay Register (Excel).',
        accept: '.xlsx,.xls,.zip',
        inputLabel: 'Pay register file',
      },
      {
        key: 'timesheet',
        n: 5,
        title: 'Timesheet',
        gives: "Each person's hours per client, day by day.",
        from: 'entomo → Timesheet → "Timesheet Comprehensive" export.',
        accept: '.xlsx,.xls,.zip',
        inputLabel: 'Timesheet file',
      },
    ],
  },
];

export const ALL_FILES = FILE_GROUPS.flatMap((g) => g.files);

/** An entomo file picked on its own, kept in the browser until the other one comes. */
export type HeldFile = { key: EntomoKey; file: File };

export type FileState = {
  status: 'done' | 'needed' | 'waiting' | 'loading';
  /** What is in: the applied file's name, or for the set-up what it holds. */
  name: string | null;
  /** A line under the row in the warning colour. */
  note?: string;
};

const OTHER: Record<EntomoKey, EntomoKey> = {
  pay: 'timesheet',
  timesheet: 'pay',
};
const WORD: Record<EntomoKey, string> = {
  pay: 'pay register',
  timesheet: 'timesheet',
};

/**
 * Each file's state for the month. The set-up is in once the book has report heads; the trial
 * balance and client revenue once the month has them applied; the pay register and the timesheet
 * once the month's applied timesheet upload exists (an older single "Cost-Centre TimeSheet
 * Allocation" sheet counts as both). A held entomo file marks its row as waiting and asks for the
 * other one.
 */
export function fileStates(draft: DraftMonthDto | undefined, setup: SetupDto | undefined, held: HeldFile | null): Record<FileKey, FileState> {
  const u = draft?.uploads;
  const loading: FileState = { status: 'loading', name: null };
  const of = (name: string | null | undefined): FileState => (name ? { status: 'done', name } : { status: 'needed', name: null });

  const heads = setup?.reportHeads.length ?? 0;
  const ledgers = setup ? Object.keys(setup.ledgerMap ?? {}).length : 0;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const setupState: FileState = !setup
    ? loading
    : heads > 0
      ? {
          status: 'done',
          name: `${count(heads, 'report head')} · ${count(ledgers, 'ledger')} mapped`,
        }
      : { status: 'needed', name: null };

  // The two entomo files of the applied month: the one named like a pay register is shown on row 4.
  const ts = u?.timesheet;
  const names = ts?.stats.files?.length ? ts.stats.files : ts ? [ts.fileName] : [];
  const payName = names.find((n) => /pay/i.test(n)) ?? names[0];
  const tsName = names.length > 1 ? (names.find((n) => n !== payName) ?? names[1]) : names[0];
  const entomo: Record<EntomoKey, FileState> = {
    pay: of(payName),
    timesheet: of(tsName),
  };
  if (held) {
    entomo[held.key] = {
      status: 'waiting',
      name: held.file.name,
      note: `Chosen · waiting for the ${WORD[OTHER[held.key]]}`,
    };
    entomo[OTHER[held.key]] = {
      status: 'needed',
      name: null,
      note: `Now upload the ${WORD[OTHER[held.key]]}`,
    };
  }

  if (!draft)
    return {
      setup: setupState,
      tb: loading,
      sales: loading,
      pay: loading,
      timesheet: loading,
    };
  return {
    setup: setupState,
    tb: of(u?.tb?.fileName),
    sales: of(u?.sales?.fileName),
    ...entomo,
  };
}

/** How many of the five files are in. */
export const filesIn = (states: Record<FileKey, FileState>) => Object.values(states).filter((s) => s.status === 'done').length;
