'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useReducedMotion } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { Chip, Tag } from '@/components/ui/spectrum-chip';
import { NotificationKindTile } from '@/components/notifications/notification-kind';
import { NOTIFICATION_KIND_LOOK } from '@/components/notifications/notification-kind-look';
import { useQuery } from '@tanstack/react-query';
import { useApp } from '@/context/AppContext';
import { useShellAppearance } from '@/hooks/use-shell-appearance';
import {
  formatNotificationWhen,
  notificationOpenHref,
} from '@/lib/notifications/notification-dismiss';
import {
  NOTIFICATION_BELL_SELECTOR,
  NOTIFICATION_BELL_TARGET_SELECTOR,
  NOTIFICATION_GENIE_LAND_EVENT,
  NOTIFICATION_KIND_LABEL,
  NOTIFICATION_SHOW_EVENT,
  addNotificationPopupIds,
  readNotificationPopupIds,
  selectNotificationPopups,
  type NotificationShowDetail,
} from '@/lib/notifications/notification-popup';
import { notificationDirection, type AppNotification } from '@/lib/checklist/checklist-notifications';
import {
  notificationDetailRows,
  notificationHeadline,
  notificationOpenLabel,
} from '@/lib/notifications/notification-detail';
import { GenieCard, createPopupQueue } from '@/components/notifications/genie-popup';

const popupQueue = createPopupQueue<AppNotification>();

function NotificationGenieCard({
  item,
  replay,
  remaining,
  reduceMotion,
  onParked,
  onSkipAll,
}: {
  item: AppNotification;
  replay: boolean;
  /** Cards still waiting behind this one. */
  remaining: number;
  reduceMotion: boolean;
  onParked: () => void;
  onSkipAll: () => void;
}) {
  const { user, markNotificationRead } = useApp();
  const { title, message } = notificationHeadline(item);
  const rows = notificationDetailRows(item);
  const sent = notificationDirection(item.kind) === 'sent';
  // GL-01: the step it names for the reader's role, or the project overview for an old row.
  const openHref = notificationOpenHref(item, user?.role);
  const openLabel = notificationOpenLabel(item, openHref);
  const leave = () => {
    markNotificationRead(item.id);
    onParked();
  };

  return (
    <GenieCard
      kind="notification"
      bellTargetSelector={NOTIFICATION_BELL_TARGET_SELECTOR}
      bellSelector={NOTIFICATION_BELL_SELECTOR}
      fallbackRight={48}
      landEvent={NOTIFICATION_GENIE_LAND_EVENT}
      remaining={remaining}
      reduceMotion={reduceMotion}
      onParked={onParked}
      onSkipAll={onSkipAll}
      dismissVariant={openLabel ? 'quiet' : 'default'}
      header={
        <div className="flex min-w-0 items-center gap-3">
          <NotificationKindTile kind={item.kind} size={36} />
          <div className="min-w-0">
            <p id="notification-live-title" className="text-[12.5px] font-medium text-ink-muted">
              {replay ? 'Notification' : 'New notification'}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Chip fixed tone={NOTIFICATION_KIND_LOOK[item.kind]?.tone}>
                {sent ? 'Email' : NOTIFICATION_KIND_LABEL[item.kind]}
              </Chip>
              <time dateTime={item.createdAt} className="text-[12.5px] tabular-nums text-ink-muted">
                {formatNotificationWhen(item.createdAt)}
              </time>
            </div>
          </div>
        </div>
      }
      body={
        <>
          <p className="text-[15px] font-medium leading-snug text-ink">{title}</p>
          {message ? (
            <p className="mt-1 whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-ink-2">{message}</p>
          ) : null}
          {rows.length > 0 ? (
            <dl
              className="mt-4 grid grid-cols-[72px_minmax(0,1fr)] gap-x-3 gap-y-1.5 border-t border-line-soft pt-3 text-[13px]"
              data-notification-detail=""
            >
              {rows.map((row) => (
                <Fragment key={row.key}>
                  <dt className="text-ink-muted">{row.label}</dt>
                  <dd className="min-w-0 break-words text-ink" data-detail-key={row.key}>
                    {row.tone ? <Tag tone={row.tone}>{row.value}</Tag> : row.value}
                  </dd>
                </Fragment>
              ))}
            </dl>
          ) : null}
        </>
      }
      actions={
        openHref && openLabel ? (
          <Button asChild>
            {/* A ready export links to its file (GL-06, PR-02): a plain download link, not a page. */}
            {openLabel === 'Download' ? (
              <a href={openHref} download onClick={leave}>
                Download
              </a>
            ) : (
              <Link href={openHref} onClick={leave}>
                {openLabel}
              </Link>
            )}
          </Button>
        ) : null
      }
    />
  );
}

/**
 * The one notification pop-up: new rows pop up by themselves, and a click on any row in the bell,
 * the history page or the client portal opens it (`requestNotificationPopup`). Mounted by the staff
 * shell and by the client portal; `theme` carries the portal's own light or dark choice, which
 * lives on the portal root rather than on <html>.
 */
export function NotificationLivePopup({ theme }: { theme?: 'light' | 'dark' } = {}) {
  const { user } = useApp();
  const list = useQuery({
    queryKey: ['notifications', user?.id],
    queryFn: async () => {
      const res = await fetch('/api/notifications');
      if (!res.ok) throw new Error('notifications_failed');
      const data = (await res.json()) as { notifications?: AppNotification[] };
      return data.notifications ?? [];
    },
    enabled: Boolean(user?.id),
    staleTime: 30_000,
    notifyOnChangeProps: ['data', 'error'],
  });
  const osReduce = useReducedMotion();
  const { reduceMotion: prefReduce } = useShellAppearance();
  const reduceMotion = Boolean(osReduce) || prefReduce;
  const [queue, setQueue] = useState<AppNotification[]>([]);
  const [gap, setGap] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [showNonce, setShowNonce] = useState(0);
  const items = list.data;
  const itemKey = items?.map((item) => item.id).join('|') ?? '';

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!user?.id || !items) return;
    const poppedIds = readNotificationPopupIds(user.id);
    const { queue: incoming, seedIds } = selectNotificationPopups({ items, poppedIds });
    if (poppedIds === null || seedIds.length > 0) {
      addNotificationPopupIds(user.id, seedIds);
    }
    setQueue((prev) => {
      const next = popupQueue.merge(user.id, incoming);
      if (prev.length === next.length && prev.every((row, i) => row.id === next[i]?.id)) {
        return prev;
      }
      return next;
    });
  }, [user?.id, itemKey, items]);

  useEffect(() => {
    if (!user?.id) return;
    const onShow = (event: Event) => {
      const item = (event as CustomEvent<NotificationShowDetail>).detail?.notification;
      if (!item) return;
      setGap(false);
      setQueue(popupQueue.enqueueManual(user.id, item));
      setShowNonce((n) => n + 1);
    };
    window.addEventListener(NOTIFICATION_SHOW_EVENT, onShow);
    return () => window.removeEventListener(NOTIFICATION_SHOW_EVENT, onShow);
  }, [user?.id]);

  const onParked = useCallback(() => {
    if (!user?.id) return;
    const parkedId = popupQueue.front(user.id)?.id;
    setGap(true);
    window.setTimeout(
      () => {
        const front = popupQueue.front(user.id);
        if (front && parkedId && front.id === parkedId) {
          setQueue(popupQueue.shift(user.id));
        }
        setGap(false);
      },
      reduceMotion ? 60 : 120,
    );
  }, [reduceMotion, user?.id]);

  const userId = user?.id;
  const onSkipAll = useCallback(() => {
    if (!userId) return;
    setQueue(popupQueue.keepOnlyFront(userId));
  }, [userId]);

  const current = !gap ? queue[0] : undefined;
  if (!mounted || typeof document === 'undefined' || !current) return null;

  const card = (
    <NotificationGenieCard
      key={`${current.id}-${showNonce}`}
      item={current}
      replay={popupQueue.manualIds.has(current.id)}
      remaining={Math.max(0, queue.length - 1)}
      reduceMotion={reduceMotion}
      onParked={onParked}
      onSkipAll={onSkipAll}
    />
  );
  return createPortal(theme ? <div data-theme={theme}>{card}</div> : card, document.body);
}
