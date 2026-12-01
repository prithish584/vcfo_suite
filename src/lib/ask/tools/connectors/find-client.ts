import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { maskIdentityNumbers } from '@/lib/ask/mask';
import { listClientFolders, openClientsRoot, type ClientFolder, type ClientsRoot } from '@/lib/sharepoint/client-folder';
import { rankSimilarNames } from '@/lib/sharepoint/match';
import { routeKey } from '../staff';
import type { StaffAreaContext } from '../staff-areas';
import { numberArg, type AskTool } from '../types';
import { folderListRefusal, markClientFolders } from './sharepoint';

/**
 * FIND CLIENT (docs/specs/ask-general/SPEC.md, Changes 6).
 *
 * Names close to the one the person typed, from two places: the clients in the app the caller can
 * see (`data.engagements`, which holds only what the scoped repositories returned) and the folders
 * directly under SharePoint's Clients folder. Both are ranked with `rankSimilarNames`, which works
 * on the same core names `matchClientFolder` uses, so "WebPT" finds "Web PT Pvt Ltd". A SharePoint
 * folder that already belongs to a client the caller can see says which one.
 *
 * Read only. When SharePoint cannot be read (not connected, an old token, Graph down), the app
 * matches still come back, with the reason and a connect hint beside them; the tool never throws.
 */

export type FindClientDeps = {
  openRoot: (ctx: AuthContext) => Promise<ClientsRoot>;
  listFolders: (root: ClientsRoot) => Promise<ClientFolder[]>;
};

const graphDeps: FindClientDeps = {
  openRoot: (ctx) => openClientsRoot(ctx),
  listFolders: (root) => listClientFolders(root),
};

type Match =
  | { name: string; source: 'app'; score: number; engagementId: string }
  | { name: string; source: 'sharepoint'; score: number; inApp: boolean; client?: string; engagementId?: string };

export function createFindClientTool(deps: FindClientDeps = graphDeps): AskTool<StaffAreaContext> {
  return {
    definition: {
      name: 'findClient',
      description:
        'Client names similar to a name, from the clients in the app you can see and the client folders on SharePoint (SteadFast/Clients), best match first, each with a score from 0 to 1. Use it for "search similar name to X" or before creating a client, to avoid a duplicate. Read only.',
      input_schema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'The client or company name to look for' },
          limit: { type: 'number', description: 'How many matches, default 10, max 25' },
        },
        required: ['name'],
        additionalProperties: false,
      },
    },
    run: async ({ ctx, data }, input) => {
      if (ctx.role === 'client') return { error: 'not_available', message: 'Searching clients is not available here.' };
      const name = typeof input.name === 'string' ? input.name.trim().slice(0, 120) : '';
      if (!name) return { error: 'no_name', message: 'Tell me the client name to look for.' };
      const limit = numberArg(input, 'limit', 10, 25);

      const app: Match[] = rankSimilarNames(name, data.engagements, (e) => e.engagement.companyName).map(({ item, score }) => ({
        name: maskIdentityNumbers(item.engagement.companyName),
        source: 'app',
        score,
        engagementId: routeKey(item),
      }));

      let sharepoint: Match[] = [];
      let refused: ReturnType<typeof folderListRefusal> | null = null;
      try {
        const root = await deps.openRoot(ctx);
        const folders = (await deps.listFolders(root)).filter((f) => !f.name.startsWith('.'));
        // Rank on the real names, then show the masked ones, so a masked number never changes the score.
        sharepoint = rankSimilarNames(name, folders, (f) => f.name).map(({ item, score }) => {
          const row = markClientFolders([item], data.engagements)[0]!;
          return row.inApp
            ? { name: row.folder, source: 'sharepoint', score, inApp: true, client: row.client, engagementId: row.engagementId }
            : { name: row.folder, source: 'sharepoint', score, inApp: false };
        });
      } catch (error) {
        refused = folderListRefusal(error);
      }

      // App rows first on equal scores, so a client that already exists is seen before its folder.
      const matches = [...app, ...sharepoint].sort((a, b) => b.score - a.score).slice(0, limit);
      return {
        query: maskIdentityNumbers(name),
        count: matches.length,
        matches,
        ...(refused ? { sharepoint: refused } : {}),
      };
    },
  };
}

export const FIND_CLIENT_TOOLS: Record<string, AskTool<StaffAreaContext>> = { findClient: createFindClientTool() };
