/**
 * The order a whole-folder fetch reads a client's files in. A fill needs the client's details first:
 * the KYC papers, the "Basic Data" sheet, the incorporation papers and the foreign parent's papers.
 * Payroll, invoices, returns and archives come last, because they rarely answer a checklist field.
 * The score reads the folder names and the file name together, so "KYC/Asha Rao/scan.pdf" ranks high.
 */

/** Words that mark a file a fill needs, with how much each one counts. */
const USEFUL: ReadonlyArray<readonly [RegExp, number]> = [
  [/\bkyc\b/, 50],
  [/\bbasic\s*data\b|\bclient\s*details\b|\bincorporation\s*(?:data|details|info)/, 50],
  [/\bforeign\s*entity\b|\bparent\s*(?:company|entity)\b/, 40],
  [/\bincorporation\b|\bspice\b|\bcoi\b|\bcertificate of incorporation\b/, 35],
  [/\bdirectors?\b|\bpromoters?\b|\bsubscribers?\b|\bshareholders?\b/, 30],
  [/\bpan\b|\baadhaa?r\b|\bpassport\b|\bdriving\b|\blicen[cs]e\b|\bphoto(?:graph)?\b/, 30],
  [/\bboard\s*res(?:olution)?\b|\bbr\b|\bmoa\b|\baoa\b|\bdir\s*2\b|\bconsent\b/, 25],
  [/\bnoc\b|\butility\b|\belectricity\b|\brent(?:al)?\s*agreement\b|\blease\b|\bregistered\s*office\b/, 20],
  [/\bsrn\b|\bchallan\b|\bapproval\b|\bdin\b|\bmca\b|\binc\s*20a\b|\bagile\b/, 15],
];

/** Words that mark a file a fill rarely needs. */
const NOT_USEFUL: ReadonlyArray<readonly [RegExp, number]> = [
  [/\barchive[ds]?\b|\bold\b|\bbackup\b|\bsuperseded\b/, 40],
  [/\bpay\s*(?:roll|slip|sheet)s?\b|\battendance\b|\bsalary\b/, 35],
  [/\binvoices?\b|\bbills? payable\b|\breceivables?\b|\bledger\b|\btally\b/, 30],
  [/\bgstr\b|\breturns?\b|\btds\b|\bbank\s*statements?\b|\bstatements?\b/, 30],
];

const words = (path: string) =>
  path
    .toLowerCase()
    .replace(/\.[a-z0-9]{1,5}$/, '')
    .replace(/[_\-./\\]+/g, ' ')
    .replace(/\s+/g, ' ');

/** How useful a file is to a fill, from its path: higher reads first. Zero for a name that says nothing. */
export function fetchPriority(path: string): number {
  const text = ` ${words(path)} `;
  let score = 0;
  for (const [pattern, weight] of USEFUL) if (pattern.test(text)) score += weight;
  for (const [pattern, weight] of NOT_USEFUL) if (pattern.test(text)) score -= weight;
  return score;
}

/** The items in fill order: the most useful first, and the folder's own order kept among equals. */
export function byFetchPriority<T extends { path: string }>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({ item, index, score: fetchPriority(item.path) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ item }) => item);
}
