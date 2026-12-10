import { Suspense } from 'react';
import { pageMetadata } from '@/lib/shell/page-metadata';
import { ChangePasswordPage } from '@/views/auth/ChangePasswordPage';

export const metadata = pageMetadata('Set a new password', 'Choose your own password for VCFO Suite');

/**
 * Audit I-058: every signed-in person who must change the password comes here (`proxy.ts`).
 * A signed-out visitor goes to /login first. The page reads `?next=`, so it sits in Suspense.
 */
export default function ChangePassword() {
  return (
    <Suspense fallback={null}>
      <ChangePasswordPage />
    </Suspense>
  );
}
