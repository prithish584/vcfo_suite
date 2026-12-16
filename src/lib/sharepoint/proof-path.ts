/**
 * Where a filing proof is saved in the client's SharePoint folder, and what the upload dialog says
 * about it. Pure, so the client side can read the copy too.
 */

export type ProofSharepointSkip = 'off' | 'demo' | 'not_connected' | 'reconnect' | 'no_folder' | 'failed';

export type ProofSharepointResult =
  | { status: 'saved'; webUrl: string | null; folder: string }
  | { status: 'skipped'; reason: ProofSharepointSkip };

/** The line under "Proof uploaded" when the proof was not saved to SharePoint. Empty: say nothing. */
export const PROOF_SHAREPOINT_COPY: Record<ProofSharepointSkip, string> = {
  off: '',
  demo: 'Demo logins do not save to SharePoint.',
  not_connected: 'Not saved to SharePoint: connect Microsoft 365 in Settings > Connections first.',
  reconnect: 'Not saved to SharePoint: reconnect Microsoft 365 in Settings > Connections once.',
  no_folder: "Not saved to SharePoint: link this project's SharePoint folder first.",
  failed: 'Not saved to SharePoint just now. The proof is saved in VCFO Suite.',
};

/** The folder under the client folder that holds every saved proof. */
export const PROOFS_FOLDER = 'Compliance proofs';

/** SharePoint refuses " * : < > ? / \ | in a name, and a name that starts or ends with a space or a dot. */
export function cleanName(name: string, fallback: string): string {
  const cleaned = name
    .replace(/["*:<>?/\\|#%]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 120);
  return cleaned || fallback;
}

/** `Compliance proofs/<filing>/<file>` under the client folder; the folder part for the dialog too. */
export function proofSharepointPath(filingName: string, fileName: string): { folder: string; relative: string } {
  const folder = `${PROOFS_FOLDER}/${cleanName(filingName, 'Filing')}`;
  return { folder, relative: `${folder}/${cleanName(fileName, 'proof')}` };
}
