'use client';

/**
 * Audit I-058: the "Set a new password" page at /change-password. A person whose account still
 * has a password that someone else chose comes here from every page (`proxy.ts`) until they
 * choose their own. The person types the current password, a new password and the new password
 * again. The page posts to `/api/account/password`. Then it refreshes the session cookie, so the
 * flag clears, and it opens the page the person first asked for.
 */
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { signOut, useSession } from 'next-auth/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SbcLogo } from '@/components/brand/SbcLogo';
import { MIN_NEW_PASSWORD_LENGTH, afterPasswordChangePath, changePasswordFormError } from '@/lib/password/policy';

export function ChangePasswordPage() {
  const searchParams = useSearchParams();
  const { data: session, update } = useSession();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const forced = (session?.user as { mustChangePassword?: boolean } | undefined)?.mustChangePassword === true;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const formError = changePasswordFormError(current, next, confirm);
    if (formError) {
      setError(formError);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/account/password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(body.message ?? 'We could not change your password. Try again.');
      // The session cookie still says "must change"; this request writes a fresh one.
      await update();
      window.location.assign(afterPasswordChangePath(searchParams?.get('next')));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'We could not change your password. Try again.');
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-screen place-items-center bg-surface p-4">
      <div className="w-full max-w-[420px] rounded-md border-1.5 border-line bg-surface-raised p-6 shadow-tile">
        <SbcLogo variant="lockup" size={28} decorative />
        <form className="mt-6 grid gap-3" onSubmit={(e) => void submit(e)} noValidate>
          <h1 className="m-0 text-[18px] font-medium text-ink">Set a new password</h1>
          <p className="m-0 text-[14px] text-ink-2">
            {forced
              ? 'Your account uses a temporary password. Choose your own password before you continue.'
              : 'Choose a new password for your account.'}
          </p>
          {session?.user?.email ? <p className="m-0 font-mono text-[13px] text-ink-muted">{session.user.email}</p> : null}
          <label htmlFor="cp-current" className="grid gap-1.5 text-[13px] font-medium text-ink-2">
            Current password
            <Input
              id="cp-current"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </label>
          <label htmlFor="cp-new" className="grid gap-1.5 text-[13px] font-medium text-ink-2">
            New password
            <Input id="cp-new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
            <span className="text-[12px] font-normal text-ink-muted">
              At least {MIN_NEW_PASSWORD_LENGTH} characters. Do not use the temporary password.
            </span>
          </label>
          <label htmlFor="cp-confirm" className="grid gap-1.5 text-[13px] font-medium text-ink-2">
            Type the new password again
            <Input
              id="cp-confirm"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </label>
          {error ? (
            <span role="alert" className="text-[13px] font-medium text-danger">
              {error}
            </span>
          ) : null}
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save new password'}
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void signOut({ callbackUrl: '/login' })}>
            Sign out
          </Button>
        </form>
      </div>
    </main>
  );
}
