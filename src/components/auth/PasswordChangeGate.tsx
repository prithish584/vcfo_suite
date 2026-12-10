'use client';

/**
 * Audit I-058: the browser side of the forced password change. The proxy reads the flag from
 * the session cookie. A cookie made before the flag was set does not carry it until
 * `SessionProvider` fetches `/api/auth/session` again. When that fetch says the person must change
 * the password, this gate opens /change-password at once. It renders nothing.
 */
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { CHANGE_PASSWORD_PATH } from '@/lib/password/policy';

export function PasswordChangeGate() {
  const { data: session } = useSession();
  const pathname = usePathname();
  const mustChange = (session?.user as { mustChangePassword?: boolean } | undefined)?.mustChangePassword === true;

  useEffect(() => {
    if (!mustChange || !pathname || pathname === CHANGE_PASSWORD_PATH) return;
    const next = `${pathname}${window.location.search}`;
    window.location.replace(`${CHANGE_PASSWORD_PATH}?${new URLSearchParams({ next }).toString()}`);
  }, [mustChange, pathname]);

  return null;
}
