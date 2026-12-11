/**
 * The build stamp for the account menu (taste sweep P29): "v<short sha> · built 11 Dec 02:30".
 * `NEXT_PUBLIC_BUILD_SHA` and `NEXT_PUBLIC_BUILD_TIME` are inlined at build time (`next.config.mjs`
 * reads them from the Docker build args, or from git on a local build). Nothing here reads git
 * at run time. With neither value known, there is no label.
 */

const SHORT_SHA_LENGTH = 7;
/** The firm works on India time, so the deploy time reads the same for everyone. */
const BUILD_TIME_ZONE = 'Asia/Kolkata';

const STAMP_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: BUILD_TIME_ZONE,
});

function stampOf(iso: string | undefined): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const part = (type: Intl.DateTimeFormatPartTypes) => STAMP_FORMAT.formatToParts(at).find((p) => p.type === type)?.value ?? '';
  return `${part('day')} ${part('month')} ${part('hour')}:${part('minute')}`;
}

export function formatBuildLabel(sha: string | undefined, builtAt: string | undefined): string | null {
  const short = sha?.trim().slice(0, SHORT_SHA_LENGTH);
  const when = stampOf(builtAt?.trim());
  const parts = [short ? `v${short}` : null, when ? `built ${when}` : null].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** The label of this build, or null when the build did not record one. */
export function buildLabel(): string | null {
  return formatBuildLabel(process.env.NEXT_PUBLIC_BUILD_SHA, process.env.NEXT_PUBLIC_BUILD_TIME);
}
