import 'server-only';

import { azureClientSecret, isInvalidClient } from '@/lib/secrets/app-secrets';
import { withSecretRetry } from '@/lib/secrets/runtime-secret';
import { sharepointConfig } from './config';

/**
 * The app's own Microsoft Graph token for the upload mirror (Dec 2026). It uses the client
 * credentials flow of the same Azure app and secret as the Outlook connection, so no person's
 * token is needed and a file a client uploads still reaches SharePoint.
 *
 * The admin grants the app `Sites.Selected` (application) and then Write on the one site
 * (steadfast_files) only, so this token can reach no other site. See docs/context/notes/sharepoint.md.
 *
 * Off unless SHAREPOINT_MIRROR_ENABLED is true, SHAREPOINT_SITE_URL is set and the tenant is a real
 * tenant (the client credentials flow refuses `common`).
 */

const GRAPH_DEFAULT_SCOPE = 'https://graph.microsoft.com/.default';
/** A token is used until this long before it ends, so a slow upload does not run past it. */
const EARLY_MS = 5 * 60 * 1000;

export type MirrorConfigGap = 'off' | 'no_site' | 'no_tenant' | 'no_app';

/** Why the mirror cannot run, or null when it can. Reads env only. */
export function sharepointMirrorGap(env: Record<string, string | undefined> = process.env): MirrorConfigGap | null {
  if (env.SHAREPOINT_MIRROR_ENABLED?.trim().toLowerCase() !== 'true') return 'off';
  if (!sharepointConfig(env)) return 'no_site';
  const tenant = env.AZURE_AD_TENANT_ID?.trim();
  if (!tenant || ['common', 'organizations', 'consumers'].includes(tenant.toLowerCase())) return 'no_tenant';
  if (!env.AZURE_AD_CLIENT_ID?.trim()) return 'no_app';
  return null;
}

export function sharepointMirrorEnabled(): boolean {
  return sharepointMirrorGap() === null && azureClientSecret.configured();
}

export class AppTokenError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'AppTokenError';
  }
}

let cached: { access: string; until: number } | null = null;

/** Forgets the cached token (tests, and after Graph refuses one). */
export function resetAppToken(): void {
  cached = null;
}

/** A Graph token for the app itself. Cached until five minutes before it ends. */
export async function sharepointAppToken(now: () => number = Date.now): Promise<string> {
  if (cached && cached.until > now()) return cached.access;
  const gap = sharepointMirrorGap();
  if (gap) throw new AppTokenError(`sharepoint_mirror_${gap}`, 0, gap);
  const tenant = process.env.AZURE_AD_TENANT_ID!.trim();
  const clientId = process.env.AZURE_AD_CLIENT_ID!.trim();
  if (!azureClientSecret.configured()) throw new AppTokenError('sharepoint_mirror_no_secret', 0, 'no_app');
  const json = await withSecretRetry(
    azureClientSecret,
    async (clientSecret) => {
      const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          scope: GRAPH_DEFAULT_SCOPE,
          grant_type: 'client_credentials',
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
      if (!res.ok || !body.access_token) {
        // The description can be long; the code and the first line are enough to act on.
        const reason = (body.error_description || body.error || 'token_failed').split('\n')[0]!.slice(0, 200);
        throw Object.assign(new AppTokenError(reason, res.status, body.error), { code: body.error, status: res.status });
      }
      return body;
    },
    isInvalidClient,
  );
  const lifetimeMs = Math.max(60, Number(json.expires_in) || 3600) * 1000;
  cached = { access: json.access_token!, until: now() + lifetimeMs - EARLY_MS };
  return cached.access;
}
