'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { copyToClipboard } from './copy-text';

/**
 * One copy control for Ask VCFO: a message, an answer or the whole chat. It shows "Copied" for a
 * moment, and says so when the browser refused the clipboard.
 */
export function CopyButton({
  getText,
  label,
  showLabel = false,
  className,
}: {
  getText: () => string | Promise<string>;
  label: string;
  showLabel?: boolean;
  className?: string;
}) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const copy = async () => {
    const text = await getText();
    const ok = text ? await copyToClipboard(text) : false;
    setState(ok ? 'done' : 'failed');
    setTimeout(() => setState('idle'), 1500);
  };
  const shown = state === 'done' ? 'Copied' : state === 'failed' ? 'Could not copy' : label;
  return (
    <button type="button" onClick={copy} aria-label={shown} title={shown} className={className}>
      {state === 'done' ? <Check className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden /> : <Copy className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden />}
      {showLabel ? <span className={cn(state === 'failed' && 'text-danger')}>{shown}</span> : null}
    </button>
  );
}
