export type BellPanel = "notifications" | "announcements" | "official";

/** The tabs of the bell's panel; the developer has Announcements only, Official shows while Watch is on. */
export function panelTabItems(opts: {
  isDeveloper: boolean;
  officialOn: boolean;
  notificationsUnread: number;
  announcementsUnread: number;
}): Array<{ key: BellPanel; label: string; count?: number }> {
  const count = (n: number) => (n > 0 ? n : undefined);
  return [
    ...(opts.isDeveloper ? [] : [{ key: "notifications" as const, label: "Notifications", count: count(opts.notificationsUnread) }]),
    { key: "announcements" as const, label: "Announcements", count: count(opts.announcementsUnread) },
    ...(opts.officialOn && !opts.isDeveloper ? [{ key: "official" as const, label: "Official" }] : []),
  ];
}

/** The page of official updates for this person's shell: `/app/<role>/watch`. */
export function officialUpdatesHref(announcementsHref: string): string {
  return announcementsHref.replace(/\/announcements$/, "/watch");
}
