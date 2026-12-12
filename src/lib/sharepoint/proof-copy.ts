import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { filingProofSharepointTarget, recordProofSharepointCopy } from '@/db/repositories/client-compliances';
import { getGraphFileWriteAccess } from '@/db/repositories/outlook-connections';
import { sharepointWriteRequested } from '@/lib/outlook/oauth';
import { resolveProjectFolder, SharepointRefused } from './client-folder';
import { graphUploadFile } from './graph';
import { proofSharepointPath, type ProofSharepointResult } from './proof-path';

export { PROOF_SHAREPOINT_COPY, type ProofSharepointResult } from './proof-path';

/**
 * Saves a proof a staff member just uploaded on a filing (challan, acknowledgement) into the
 * project's SharePoint client folder as well, under `Compliance proofs/<filing>/`, as that person
 * and with their own token, so SharePoint's own permissions apply. The upload in the app never
 * depends on it: every failure comes back as a reason the dialog can show, never as an error.
 *
 * Off unless SHAREPOINT_WRITE_ENABLED is true. Demo logins never reach SharePoint.
 */
export async function saveProofToSharepoint(
  ctx: AuthContext,
  instanceId: string,
  proofId: string,
  file: { name: string; type: string; bytes: Uint8Array },
): Promise<ProofSharepointResult> {
  if (!sharepointWriteRequested()) return { status: 'skipped', reason: 'off' };
  if (ctx.demo) return { status: 'skipped', reason: 'demo' };
  try {
    const token = await getGraphFileWriteAccess(ctx);
    if (token.ok === false) return { status: 'skipped', reason: token.code };
    const target = await filingProofSharepointTarget(ctx, instanceId);
    const folder = await resolveProjectFolder(ctx, target.engagementId);
    if (folder.kind !== 'linked') return { status: 'skipped', reason: 'no_folder' };
    const path = proofSharepointPath(target.filingName, file.name);
    const item = await graphUploadFile(token.access, folder.link.driveId, folder.link.folderId, path.relative, file.bytes, file.type);
    await recordProofSharepointCopy(ctx, instanceId, proofId, { driveId: folder.link.driveId, itemId: item.id, webUrl: item.webUrl ?? null });
    return { status: 'saved', webUrl: item.webUrl ?? null, folder: `${folder.link.folderName}/${path.folder}` };
  } catch (error) {
    if (error instanceof SharepointRefused) {
      if (error.code === 'not_connected' || error.code === 'reconnect') return { status: 'skipped', reason: error.code };
      if (error.code === 'no_project' || error.code === 'no_clients_folder' || error.code === 'not_configured') return { status: 'skipped', reason: 'no_folder' };
    }
    console.error('[sharepoint] saving a proof failed', error instanceof Error ? error.message.slice(0, 200) : error);
    return { status: 'skipped', reason: 'failed' };
  }
}
