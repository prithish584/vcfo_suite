"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Plus, X } from "lucide-react";
import { useApp } from "@/context/AppContext";
import {
  announcementMatchesFilter,
  canWriteAnnouncements,
  requestAnnouncementPopup,
  roleAnnouncementsPath,
  type AnnouncementListFilter,
} from "@/lib/notifications/announcements";
import { AnnouncementComposeForm } from "@/components/announcements/AnnouncementCompose";
import { formatAnnouncementWhen } from "@/components/announcements/AnnouncementList";
import { Chip } from "@/components/ui/spectrum-chip";
import { SpectrumTabs } from "@/components/ui/spectrum-tabs";
import type { AnnouncementFeed } from "@/components/shell/use-announcement-feed";
import { cn } from "@/lib/utils";

const FILTER_TABS: Array<{ id: AnnouncementListFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "important", label: "Important" },
  { id: "general", label: "General" },
];

/**
 * The Announcements tab of the bell's panel (it was the megaphone's menu): the list with its
 * All / Important / General filter, the compose form for people who may write, and a link to the
 * full board. A row opens the announcement pop-up and closes the panel.
 */
export function AnnouncementsPanel({
  feed,
  onClose,
}: {
  feed: AnnouncementFeed;
  onClose: () => void;
}) {
  const { user } = useApp();
  const canWrite = canWriteAnnouncements(user?.role);
  const [filter, setFilter] = useState<AnnouncementListFilter>("all");
  const [composing, setComposing] = useState(false);
  const { items, readIds, markOne } = feed;
  // The developer console has no Announcements page, so its panel has no "View all" link.
  const boardHref = user && user.role !== "developer" ? roleAnnouncementsPath(user.role) : null;
  const visible = useMemo(
    () => items.filter((item) => announcementMatchesFilter(item.kind, filter)).slice(0, 16),
    [items, filter],
  );

  return (
    <>
      <div className="flex flex-none items-center gap-2 border-b border-line-soft px-4 py-2">
        <SpectrumTabs
          label="Filter announcements"
          items={FILTER_TABS.map((tab) => ({ key: tab.id, label: tab.label }))}
          value={filter}
          onChange={(next) => setFilter(next as AnnouncementListFilter)}
        />
        {canWrite ? (
          <button
            type="button"
            className="ml-auto inline-flex items-center gap-1 text-[13px] font-medium text-brand-text hover:underline"
            aria-expanded={composing}
            onClick={() => setComposing((open) => !open)}
          >
            {composing ? <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden /> : <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />}
            {composing ? "Close" : "New"}
          </button>
        ) : null}
      </div>

      {composing && canWrite ? (
        <AnnouncementComposeForm compact idPrefix="bell-ann" onClose={() => setComposing(false)} />
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {visible.length === 0 ? (
          <p className="px-4 py-4 text-[13px] text-ink-faint">None</p>
        ) : (
          <ul>
            {visible.map((item) => {
              const isUnread = !readIds.has(item.id);
              const important = announcementMatchesFilter(item.kind, "important");
              const message = item.body.trim() || item.title;
              return (
                <li key={item.id} className="border-t border-line-soft first:border-t-0">
                  <button
                    type="button"
                    onClick={() => {
                      markOne(item.id);
                      requestAnnouncementPopup(item);
                      onClose();
                    }}
                    data-unread={isUnread ? "true" : "false"}
                    className={cn(
                      "grid w-full gap-1 px-4 py-2.5 text-left hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring",
                      isUnread && "bg-surface-sunken",
                    )}
                  >
                    {important ? (
                      <Chip tone="bad" raw className="w-fit min-w-0">
                        Important
                      </Chip>
                    ) : null}
                    <b className={cn("line-clamp-2 text-[13px] text-ink", isUnread ? "font-semibold" : "font-medium")}>{message}</b>
                    <time dateTime={item.publishedAt} className="text-[12px] text-ink-muted">
                      {formatAnnouncementWhen(item.publishedAt)}
                    </time>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {boardHref ? (
        <div className="flex flex-none items-center border-t border-line-soft px-4 py-2.5">
          <Link href={boardHref} className="mr-auto text-[13px] font-medium text-brand-text hover:underline" onClick={onClose}>
            View all announcements ›
          </Link>
        </div>
      ) : null}
    </>
  );
}
