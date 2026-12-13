'use client';

import { useEffect } from 'react';
import { LANDING_SCRIPT_SRC } from './markup';

/**
 * Runs the landing's own script (the turning record, the journey line, the guide and its tour)
 * once the server-rendered page is on screen. A fresh <script> on each visit, because the page's
 * DOM is new each time.
 */
export function LandingScript() {
  useEffect(() => {
    const el = document.createElement('script');
    el.src = LANDING_SCRIPT_SRC;
    el.async = true;
    document.body.appendChild(el);
    return () => {
      el.remove();
    };
  }, []);
  return null;
}
