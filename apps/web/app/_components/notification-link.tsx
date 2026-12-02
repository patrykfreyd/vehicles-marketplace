'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiClient } from '../_lib/api-client';

export function NotificationLink({ userId }: { userId: string }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const refresh = async () => {
      if (document.visibilityState === 'hidden') return;
      const result = await apiClient.GET('/api/v1/notifications/unread', {
        signal: controller.signal,
      });
      if (!controller.signal.aborted && result.data) setCount(result.data.unreadCount);
    };
    const update = () => void refresh().catch(() => {});
    update();
    const interval = window.setInterval(update, 30_000);
    window.addEventListener('focus', update);
    window.addEventListener('notifications-read', update);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', update);
      window.removeEventListener('notifications-read', update);
    };
  }, [userId]);
  return (
    <Link
      href="/notifications"
      className="inline-flex items-center gap-2 underline"
      aria-label={count ? `Notifications, ${count} unread` : 'Notifications'}
    >
      Notifications
      {count > 0 && (
        <span
          className="rounded-full bg-surfaceRaised px-2 text-sm font-semibold"
          aria-hidden="true"
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}
