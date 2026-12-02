import { useCallback, useState } from 'react';
import { Link, Stack, useFocusEffect, useRouter } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Button, Card, rnStyle, useTheme } from '@vehicles-marketplace/ui-mobile';
import type { MarketplaceNotification } from '@vehicles-marketplace/validation';
import { apiClient } from '../../lib/api-client';
import { useSession } from '../../lib/auth-client';
import { notificationHref } from '../../lib/notification-navigation';

export default function NotificationsScreen() {
  const { data: session } = useSession();
  const { tokens } = useTheme();
  return (
    <ScrollView
      style={rnStyle({ backgroundColor: tokens.background })}
      contentContainerStyle={{ padding: 16, gap: 12 }}
    >
      <Stack.Screen options={{ title: 'Notifications' }} />
      {session ? (
        <NotificationList key={session.user.id} />
      ) : (
        <Link href="/login" style={rnStyle({ color: tokens.text })}>
          Log in to view your notifications.
        </Link>
      )}
    </ScrollView>
  );
}

function NotificationList() {
  const { tokens } = useTheme();
  const router = useRouter();
  const [items, setItems] = useState<MarketplaceNotification[]>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (before?: string, signal?: AbortSignal) => {
    setBusy(true);
    setError('');
    try {
      const result = await apiClient.GET('/api/v1/notifications', {
        params: { query: { before } },
        signal,
      });
      if (!result.data) throw new Error();
      if (signal?.aborted) return;
      const { items, nextCursor, unreadCount } = result.data;
      setItems((previous) => (before ? [...(previous ?? []), ...items] : items));
      setCursor(nextCursor ?? null);
      setUnreadCount(unreadCount);
    } catch {
      if (!signal?.aborted) setError('Unable to load notifications.');
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      void load(undefined, controller.signal);
      return () => controller.abort();
    }, [load]),
  );

  async function open(item: MarketplaceNotification) {
    setBusy(true);
    setError('');
    try {
      if (!item.readAt) {
        const result = await apiClient.PATCH('/api/v1/notifications/{id}/read', {
          params: { path: { id: item.id } },
        });
        if (!result.data) throw new Error();
        setUnreadCount(result.data.unreadCount);
        setItems((previous) =>
          previous?.map((row) =>
            row.id === item.id ? { ...row, readAt: new Date().toISOString() } : row,
          ),
        );
      }
      const path = notificationHref(item.payload);
      if (path) router.push(path);
    } catch {
      setError('Unable to mark this notification as read.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Link
        href="/notifications/settings"
        style={rnStyle({ color: tokens.text, textDecorationLine: 'underline' })}
      >
        Notification settings
      </Link>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={rnStyle({ color: tokens.textMuted })} accessibilityLiveRegion="polite">
          {items ? `${unreadCount} unread` : 'Loading notifications…'}
        </Text>
        <Button variant="secondary" disabled={busy} onPress={() => void load()}>
          Refresh
        </Button>
      </View>
      {!!error && (
        <Text accessibilityRole="alert" style={rnStyle({ color: tokens.text })}>
          {error}
        </Text>
      )}
      {items?.length === 0 && (
        <Text style={rnStyle({ color: tokens.text })}>No notifications yet.</Text>
      )}
      {items?.map((item) => (
        <Card key={item.id}>
          <Pressable
            accessibilityRole="button"
            accessibilityHint={item.readAt ? undefined : 'Unread'}
            disabled={busy}
            onPress={() => void open(item)}
            style={rnStyle({ gap: 6 })}
          >
            <Text style={rnStyle({ color: tokens.text, fontWeight: item.readAt ? '500' : '700' })}>
              {item.title}
            </Text>
            <Text style={rnStyle({ color: tokens.textMuted })}>{item.body}</Text>
            <Text style={rnStyle({ color: tokens.textMuted, fontSize: 12 })}>
              {new Date(item.createdAt).toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'short',
              })}
            </Text>
          </Pressable>
        </Card>
      ))}
      {cursor && (
        <Button variant="secondary" disabled={busy} onPress={() => void load(cursor)}>
          Load older notifications
        </Button>
      )}
    </>
  );
}
