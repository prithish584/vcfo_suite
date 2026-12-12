'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { HOME_SWITCH_KEY } from '@/lib/home/widgets';
import HomeBoard from './HomeBoard';

/**
 * The Home switch (docs/specs/access-control/ONE-APP.md, P5). Each role's old Home stays as it is
 * and is the default. A small button turns on the new one-board Home in this browser, and the
 * board has a button back. `?home=board` and `?home=classic` set the choice from a link.
 */
export function HomeSwitch({ legacy }: { legacy: ReactNode }) {
  const [board, setBoard] = useState(false);

  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get('home');
    if (param === 'board' || param === 'classic') {
      window.localStorage.setItem(HOME_SWITCH_KEY, param === 'board' ? '1' : '0');
    }
    setBoard(window.localStorage.getItem(HOME_SWITCH_KEY) === '1');
  }, []);

  const choose = (on: boolean) => {
    window.localStorage.setItem(HOME_SWITCH_KEY, on ? '1' : '0');
    setBoard(on);
  };

  if (board) return <HomeBoard onClassic={() => choose(false)} />;
  return (
    <>
      <div className="mb-2 flex justify-end">
        <Button variant="ghost" size="sm" onClick={() => choose(true)}>
          Try the new Home
        </Button>
      </div>
      {legacy}
    </>
  );
}
