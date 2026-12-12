'use client';

import { useCallback, useEffect, useState } from 'react';
import { readOwnerScope, writeOwnerScope, type OwnerScope } from '@/views/compliances/owner-scope';

/** The remembered Mine / Team / All choice (Team until the person picks; one key for every page). */
export function useOwnerScope(): [OwnerScope, (next: OwnerScope) => void] {
  const [scope, setScope] = useState<OwnerScope>('team');
  useEffect(() => setScope(readOwnerScope()), []);
  const set = useCallback((next: OwnerScope) => {
    setScope(next);
    writeOwnerScope(next);
  }, []);
  return [scope, set];
}
