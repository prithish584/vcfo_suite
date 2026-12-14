import { redirect } from 'next/navigation';
import { requireAuth } from '@/auth/guards';
import { ROLE_UI_LABEL } from '@/lib/auth';
import { readFirmOsLinkConfig } from '@/lib/firm-os-link/config';
import { checkAuthorize, issueConsent, type Params } from '@/lib/mcp-oauth/grants';
import { mayUseLink, mcpKeyring, mcpOAuthConfig } from '@/lib/mcp-oauth/server';
import { authSecrets } from '@/auth/secrets';
import { pageMetadata } from '@/lib/shell/page-metadata';

export const metadata = pageMetadata('Connect an app', 'Let an app use VCFO Suite as you');
export const dynamic = 'force-dynamic';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** The query as single strings; a field given twice counts as missing, so checkAuthorize refuses it. */
function single(q: Record<string, string | string[] | undefined>): Params {
  const out: Params = {};
  for (const [k, v] of Object.entries(q)) if (typeof v === 'string') out[k] = v;
  return out;
}

/**
 * The sign-in consent screen for MCP apps (Claude, SBC Firm OS). Opening it changes nothing; Allow
 * posts to /api/oauth/authorize, which checks the person and the request again. Notes:
 * docs/context/notes/firm-os-link.md.
 */
export default async function AuthorizePage({ searchParams }: Props) {
  const config = mcpOAuthConfig();
  if (config.off || authSecrets().length === 0) {
    return <Shell title="Connecting apps is switched off">VCFO Suite is not taking app connections right now.</Shell>;
  }
  const raw = await searchParams;
  const params = single(raw);
  const nowS = Math.floor(Date.now() / 1000);
  const ring = mcpKeyring();
  const check = checkAuthorize(ring, config, params, nowS);
  if (check.kind === 'fatal') return <Shell title="This connection does not work">{check.message}</Shell>;
  if (check.kind === 'redirect') redirect(check.location);

  const viewer = await requireAuth();
  if (viewer.ok === false && viewer.status === 401) {
    const query = new URLSearchParams(params as Record<string, string>).toString();
    redirect(`/login?next=${encodeURIComponent(`/oauth/authorize?${query}`)}`);
  }
  if (!viewer.ok || !mayUseLink(viewer.ctx, { clients: true })) {
    return (
      <Shell title="This login cannot connect apps">
        Only active SBC staff with Ask VCFO, and client logins, can connect an app to VCFO Suite. Client partner (receivables), developer and demo logins cannot.
        {viewer.ok === false && viewer.status === 403 ? ' If you were asked to change your password, change it first and try again.' : ''}
      </Shell>
    );
  }

  const ctx = viewer.ctx;
  const r = check.request;
  const consent = issueConsent(ring, ctx.userId, r, nowS);
  // Clients never get the card tools: their link only reads.
  const writes = readFirmOsLinkConfig().writes && ctx.role !== 'client';
  const host = new URL(r.redirectUri).host;
  const hidden: Record<string, string> = {
    response_type: 'code',
    client_id: r.client.clientId,
    redirect_uri: r.redirectUri,
    code_challenge: r.challenge,
    code_challenge_method: 'S256',
    scope: r.scope,
    consent,
    ...(r.state !== null ? { state: r.state } : {}),
    ...(params.resource !== undefined ? { resource: params.resource } : {}),
  };

  return (
    <Shell title={`${r.client.name} wants to use VCFO Suite as you`}>
      <p className="mt-2 text-sm text-ink-muted">
        Signed in as <span className="font-medium text-ink">{ctx.name}</span> ({ROLE_UI_LABEL[ctx.role] ?? ctx.role}).
      </p>
      <ul className="mt-4 flex list-disc flex-col gap-1.5 rounded-md border-[1.5px] border-line p-3.5 pl-7 text-sm text-ink-2">
        <li>Read what you can see in VCFO Suite: clients, registrations, compliance, documents, meetings and reports.</li>
        <li>Only the clients and modules your role allows. Sensitive numbers stay masked.</li>
        <li>
          {writes
            ? 'Prepare approval cards for you to accept in VCFO Suite. It cannot change anything by itself.'
            : 'It cannot change anything in VCFO Suite.'}
        </li>
        <li>Every call is logged under your name.</li>
      </ul>
      <form method="post" action="/api/oauth/authorize" className="mt-5 flex gap-3">
        {Object.entries(hidden).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <button type="submit" name="action" value="allow" className="h-10 flex-1 rounded-md bg-brand text-sm font-medium text-white">
          Allow
        </button>
        <button type="submit" name="action" value="cancel" className="h-10 flex-1 rounded-md border-[1.5px] border-line-strong text-sm font-medium text-ink">
          Cancel
        </button>
      </form>
      <p className="mt-5 text-xs text-ink-muted">
        After Allow you go back to {host}. The app shows up in your devices list as &ldquo;MCP connector: {r.client.name}&rdquo;; sign it out there to disconnect it.
      </p>
    </Shell>
  );
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center gap-5 bg-surface-sunken px-4 py-12 text-ink">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <span className="grid h-7 w-7 place-items-center rounded-md bg-brand text-[13px] font-bold text-white" aria-hidden>
          V
        </span>
        VCFO Suite <span className="font-normal text-ink-muted">for SBC</span>
      </div>
      <section className="w-full max-w-lg rounded-md border border-line bg-surface p-7">
        <h1 className="text-xl font-medium">{title}</h1>
        {typeof children === 'string' ? <p className="mt-2 text-sm text-ink-muted">{children}</p> : children}
      </section>
    </main>
  );
}
