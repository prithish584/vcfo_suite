/**
 * MIS — files a set of the month's files by what each one is (owner, 3 Dec 2026: one zip, sent from
 * either import, may hold the trial balance, the client sales file, the pay register and the
 * timesheets). Pure: the caller says how to recognise an entomo file and how to stage each kind, so
 * this holds only the rules.
 *
 * - The entomo files (a pay register, the day-by-day timesheets, or the single allocation sheet) are
 *   staged together, as one month of salaries and hours.
 * - Every other file is staged on its own through the accounts import (a trial balance or a client
 *   sales file).
 * - A file that is refused is left out and named in `skipped` with the refusal's code, as long as at
 *   least one file was staged. When none was, `refuse` is called with the first refusal's code, so
 *   one unreadable file says what it always said.
 * - The staged uploads come back trial balance first, then client sales, then salaries and hours.
 */

export type MonthFile = { fileName: string; bytes: Uint8Array };
export type SkippedFile = { fileName: string; error: string };

export type SortDeps<T> = {
  isEntomo: (file: MonthFile) => Promise<boolean>;
  stageAccounts: (file: MonthFile) => Promise<T>;
  stageTimesheet: (files: MonthFile[]) => Promise<T>;
  /** The code of an error that means "this file cannot be used", or null for any other failure, which is thrown on. */
  refusalCode: (e: unknown) => string | null;
  kindOf: (staged: T) => string;
};

const KIND_ORDER: Record<string, number> = { tb: 0, sales: 1, timesheet: 2 };

export async function stageSortedFiles<T>(files: MonthFile[], deps: SortDeps<T>): Promise<{ staged: T[]; skipped: SkippedFile[]; firstRefusal: string | null }> {
  const entomo: MonthFile[] = [];
  const accounts: MonthFile[] = [];
  for (const f of files) ((await deps.isEntomo(f)) ? entomo : accounts).push(f);

  const staged: T[] = [];
  const skipped: SkippedFile[] = [];
  const attempt = async (fileName: string, stage: () => Promise<T>) => {
    try {
      staged.push(await stage());
    } catch (e) {
      const code = deps.refusalCode(e);
      if (code === null) throw e;
      skipped.push({ fileName, error: code });
    }
  };
  for (const f of accounts) await attempt(f.fileName, () => deps.stageAccounts(f));
  if (entomo.length) await attempt(entomo.map((f) => f.fileName).join(' + '), () => deps.stageTimesheet(entomo));

  // A stable sort, so two files of one kind keep the order they came in.
  const order = (t: T) => KIND_ORDER[deps.kindOf(t)] ?? 9;
  staged.sort((a, b) => order(a) - order(b));
  return { staged, skipped, firstRefusal: staged.length ? null : (skipped[0]?.error ?? null) };
}
