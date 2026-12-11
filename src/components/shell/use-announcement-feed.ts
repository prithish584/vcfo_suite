"use client";

import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/context/AppContext";
import { useAnnouncements } from "@/hooks/use-announcements";
import { ANNOUNCEMENT_READ_EVENT, readAnnouncementIds, writeAnnouncementReadIds } from "@/lib/notifications/announcements";

/** The announcements, who has read them, and the unread count (for the bell's number). */
export function useAnnouncementFeed() {
  const { user } = useApp();
  const list = useAnnouncements();
  const [readTick, setReadTick] = useState(0);

  useEffect(() => {
    const sync = () => setReadTick((n) => n + 1);
    window.addEventListener(ANNOUNCEMENT_READ_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(ANNOUNCEMENT_READ_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const items = list.data?.announcements ?? [];
  const readIds = useMemo(
    () => (user?.id ? readAnnouncementIds(user.id) : new Set<string>()),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- readTick re-reads storage after a mark or another tab
    [user?.id, items, readTick],
  );
  const unread = items.filter((item) => !readIds.has(item.id)).length;

  const markOne = (id: string) => {
    if (!user?.id) return;
    const next = new Set(readIds);
    next.add(id);
    writeAnnouncementReadIds(user.id, next);
    setReadTick((n) => n + 1);
  };

  return { items, readIds, unread, markOne };
}

export type AnnouncementFeed = ReturnType<typeof useAnnouncementFeed>;
