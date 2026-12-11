"use client";

import Link from "next/link";
import { useApp } from "@/context/AppContext";
import { useWatchUpdates } from "@/hooks/use-watch";
import { officialUpdatesHref } from "@/components/shell/bell-panel-tabs";
import { roleAnnouncementsPath } from "@/lib/notifications/announcements";
import { formatSourceDate } from "@/lib/watch/source-status";

/**
 * The Official tab of the bell's panel: the latest published official updates, each opening the
 * Official updates page. Only mounted for staff while the Watch flag is on.
 */
export function OfficialPanel({ onClose }: { onClose: () => void }) {
  const { user } = useApp();
  const query = useWatchUpdates("published");
  const rows = (query.data?.updates ?? []).slice(0, 12);
  const href = user && user.role !== "developer" ? officialUpdatesHref(roleAnnouncementsPath(user.role)) : null;

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {rows.length === 0 ? (
          <p className="px-4 py-4 text-[13px] text-ink-faint">{query.isPending ? "Loading" : "None"}</p>
        ) : (
          <ul>
            {rows.map((u) => (
              <li key={u.id} className="border-t border-line-soft first:border-t-0">
                <Link
                  href={href ?? "#"}
                  onClick={onClose}
                  className="grid gap-1 px-4 py-2.5 hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring"
                >
                  <b className="line-clamp-2 text-[13px] font-medium text-ink">{u.title}</b>
                  <span className="truncate text-[12px] text-ink-muted">
                    {[u.sourceName, formatSourceDate(new Date(u.publishedOn ?? u.createdAt))].filter(Boolean).join(" · ")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      {href ? (
        <div className="flex flex-none items-center border-t border-line-soft px-4 py-2.5">
          <Link href={href} className="mr-auto text-[13px] font-medium text-brand-text hover:underline" onClick={onClose}>
            All official updates ›
          </Link>
        </div>
      ) : null}
    </>
  );
}
