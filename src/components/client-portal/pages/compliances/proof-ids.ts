/** Id of the filing panel's Add proof button, so the Submit reason beside the button can open the file picker. */
export function addProofId(filingId: string): string {
  return `comp-add-proof-${filingId}`;
}
