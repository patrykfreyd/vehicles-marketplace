'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, Card } from '@vehicles-marketplace/ui-web';
import {
  notificationDestination,
  type MarketplaceNotification,
} from '@vehicles-marketplace/validation';
import { apiClient } from '../_lib/api-client';
import { useSession } from '../_lib/auth-client';

export default function NotificationsPage() {
  const { data: session, isPending } = useSession();
  return (
    <main className="mx-auto max-w-3xl space-y-5 p-4 sm:p-8">
      <nav className="flex justify-between gap-4">
        <Link href="/" className="underline">
          Marketplace
        </Link>
        {session && (
          <Link href="/notifications/settings" className="underline">
            Notification settings
          </Link>
        )}
      </nav>
      <h1 className="text-3xl font-semibold">Notifications</h1>
      {isPending ? (
        <p>Loading account…</p>
      ) : session ? (
        <NotificationList key={session.user.id} />
      ) : (
        <p>
          <Link href="/login" className="underline">
            Log in
          </Link>{' '}
          to view your notifications.
        </p>
      )}
    </main>
  );
}

function NotificationList() {
  const router = useRouter();
  const [items, setItems] = useState<MarketplaceNotification[]>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(
    (before?: string, signal?: AbortSignal) =>
      apiClient
        .GET('/api/v1/notifications', { params: { query: { before } }, signal })
        .then(({ data }) => {
          if (!data) throw new Error();
          if (signal?.aborted) return;
          const { items, nextCursor, unreadCount } = data;
          setItems((previous) => (before ? [...(previous ?? []), ...items] : items));
          setCursor(nextCursor ?? null);
          setUnread(unreadCount);
        })
        .catch(() => {
          if (!signal?.aborted) setError('Unable to load notifications.');
        })
        .finally(() => {
          if (!signal?.aborted) setBusy(false);
        }),
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(undefined, controller.signal);
    return () => controller.abort();
  }, [load]);

  function refresh(before?: string) {
    setBusy(true);
    setError('');
    void load(before);
  }

  async function open(item: MarketplaceNotification) {
    setBusy(true);
    setError('');
    try {
      if (!item.readAt) {
        const result = await apiClient.PATCH('/api/v1/notifications/{id}/read', {
          params: { path: { id: item.id } },
        });
        if (!result.data) throw new Error();
        setUnread(result.data.unreadCount);
        setItems((previous) =>
          previous?.map((row) =>
            row.id === item.id ? { ...row, readAt: new Date().toISOString() } : row,
          ),
        );
        window.dispatchEvent(new Event('notifications-read'));
      }
      const destination = notificationDestination(item.payload);
      if (destination?.kind === 'viewing') {
        router.push(`/viewings?viewingRequestId=${encodeURIComponent(destination.id)}`);
      } else if (destination) {
        const pages = { listing: '/listings', advert: '/my-adverts', conversation: '/messages' };
        router.push(`${pages[destination.kind]}/${encodeURIComponent(destination.id)}`);
      }
    } catch {
      setError('Unable to mark this notification as read.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <p className="text-textMuted" aria-live="polite">
          {items ? `${unread} unread` : busy ? 'Loading notifications…' : ''}
        </p>
        <Button variant="secondary" disabled={busy} onClick={() => refresh()}>
          Refresh
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {items?.length === 0 && <p>No notifications yet.</p>}
      <ul className="space-y-3">
        {items?.map((item) => (
          <li key={item.id}>
            <Card>
              <button
                type="button"
                disabled={busy}
                onClick={() => void open(item)}
                className="block w-full space-y-1 rounded-lg p-4 text-left hover:bg-surfaceRaised"
              >
                <div className="flex items-baseline justify-between gap-4">
                  <span className={item.readAt ? 'font-medium' : 'font-bold'}>
                    {item.title}
                    {!item.readAt && <span className="sr-only">, unread</span>}
                  </span>
                  <time dateTime={item.createdAt} className="shrink-0 text-sm text-textMuted">
                    {new Date(item.createdAt).toLocaleDateString('en-GB', {
                      day: 'numeric',
                      month: 'short',
                    })}
                  </time>
                </div>
                <p className="whitespace-pre-line text-sm text-textMuted">{item.body}</p>
              </button>
            </Card>
          </li>
        ))}
      </ul>
      {cursor && (
        <Button variant="secondary" disabled={busy} onClick={() => refresh(cursor)}>
          Load older notifications
        </Button>
      )}
    </>
  );
}
