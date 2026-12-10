"use client";

import { usePathname, useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { resolveShellBackAction, shouldShowShellBack } from "@/components/shell/shell-back";
import { cn } from "@/lib/utils";

/**
 * The back chevron in the top bar, beside the SBC logo (owner decision: no back button inside a
 * page). Hidden on the role home; goes back in history, or up to the parent page when there is none.
 */
export function ShellBackButton({ className }: { className?: string }) {
  const pathname = usePathname();
  const router = useRouter();

  if (!shouldShowShellBack(pathname)) return null;

  return (
    <Tooltip delayDuration={200}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label="Back"
          onClick={() => {
            const action = resolveShellBackAction(pathname, window.history.length);
            if (action.kind === "history") router.back();
            else router.push(action.href);
          }}
          className={cn(
            "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/40",
            className,
          )}
        >
          <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="px-2 py-1 text-xs">
        Back
      </TooltipContent>
    </Tooltip>
  );
}
