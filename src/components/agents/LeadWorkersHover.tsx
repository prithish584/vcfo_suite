'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { agentNameOf, type AssistAgentId } from '@/lib/assist-agents/catalog';
import { leadTitle, leadWorkers, workerState, type AgentCounts } from '@/lib/assist-agents/leads';
import { WorkerDot } from '@/components/agents/agent-faces';

const OPEN_MS = 180;
const CLOSE_MS = 220;

/** A worker's own page: its runs in the control room. */
export function workerHref(base: string, taskId: string): string {
  return `${base}/assist-runs?agent=${encodeURIComponent(taskId)}`;
}

/**
 * Hover a lead in the sidebar and a small card lists its workers, one line each (state dot and
 * form); a click opens that worker's page. The same timing as `HoverClients` (owner taste pass).
 * Keyboard users open it with focus; touch keeps the plain link.
 */
export function LeadWorkersHover({
  lead,
  base,
  counts,
  tasksOff,
  children,
  onNavigate,
}: {
  lead: AssistAgentId;
  base: string;
  counts: AgentCounts | null;
  tasksOff: readonly string[];
  children: ReactNode;
  onNavigate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => clear, [clear]);
  const later = useCallback(
    (next: boolean) => {
      clear();
      timer.current = setTimeout(() => setOpen(next), next ? OPEN_MS : CLOSE_MS);
    },
    [clear],
  );
  const workers = leadWorkers(lead);

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Anchor asChild>
        <div
          className="min-w-0"
          onPointerEnter={(e) => e.pointerType !== 'touch' && later(true)}
          onPointerLeave={(e) => e.pointerType !== 'touch' && later(false)}
          onFocus={() => later(true)}
          onBlur={() => later(false)}
        >
          {children}
        </div>
      </PopoverPrimitive.Anchor>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="right"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onPointerEnter={clear}
          onPointerLeave={() => later(false)}
          aria-label={`${leadTitle(lead)} workers`}
          className="z-50 w-[260px] max-w-[calc(100vw-24px)] overflow-hidden rounded-md border border-line bg-surface-raised text-ink shadow-float outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0"
        >
          <div className="flex items-baseline justify-between gap-2 border-b border-line-soft px-3 py-2">
            <span className="min-w-0 truncate text-[13px] font-medium">{leadTitle(lead)}</span>
            <span className="flex-none text-[12px] tabular-nums text-ink-muted">{workers.length} workers</span>
          </div>
          <ul className="max-h-[50vh] overflow-y-auto py-1">
            {workers.map((task) => (
              <li key={task.id}>
                <Link
                  href={workerHref(base, task.id)}
                  onClick={() => {
                    setOpen(false);
                    onNavigate?.();
                  }}
                  title={agentNameOf(task)}
                  className="flex items-center gap-2 px-3 py-1.5 text-[13px] hover:bg-surface-sunken focus-visible:bg-surface-sunken focus-visible:outline-none"
                >
                  <WorkerDot state={workerState(task, counts, tasksOff.includes(task.id))} />
                  <span className="min-w-0 flex-1 truncate">{task.form}</span>
                </Link>
              </li>
            ))}
          </ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
