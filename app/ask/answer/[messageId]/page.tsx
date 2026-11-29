import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireAuth } from '@/auth/guards';
import { getAskAnswerForPage } from '@/db/repositories/ask-messages';
import { roleHomePath } from '@/lib/auth-routes';
import type { Role } from '@/lib/auth';
import { pageMetadata } from '@/lib/shell/page-metadata';
import { AskAnswerPage } from '@/views/ask/AskAnswerPage';

export const metadata = pageMetadata('Ask VCFO answer', 'One Ask VCFO answer as a page to print or save as PDF');
export const dynamic = 'force-dynamic';

/**
 * /ask/answer/<messageId> — "Open as page" on a staff answer card. It sits outside /app so no
 * shell is drawn. Signed out goes to the login, a client goes home, and the repository returns the
 * answer only to the person who owns the conversation.
 */
export default async function AskAnswerRoute({ params }: { params: Promise<{ messageId: string }> }) {
  const { messageId } = await params;
  const guard = await requireAuth();
  if (guard.ok === false) redirect(`/login?next=${encodeURIComponent(`/ask/answer/${messageId}`)}`);
  const { ctx } = guard;
  // Staff only: a client or a receivables partner goes to their own home.
  if (ctx.role === 'client' || ctx.role === 'partner') redirect(roleHomePath(ctx.role as Role));

  const found = await getAskAnswerForPage(ctx, messageId);
  if (!found) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-surface px-4 text-center text-ink">
        <p className="max-w-md text-[14px] text-ink-muted">This answer is not in your conversations.</p>
        <Link href={roleHomePath(ctx.role as Role)} className="text-[14px] font-medium text-brand-text hover:underline">
          Back to the app
        </Link>
      </main>
    );
  }
  return <AskAnswerPage answer={found.answer} question={found.question} createdAt={found.createdAt} />;
}
