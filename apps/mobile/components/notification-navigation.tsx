import { useCallback, useEffect, useState } from 'react';
import { Link, useFocusEffect, usePathname, useRouter } from 'expo-router';
import { AppState, Text } from 'react-native';
import { NotificationPayloadSchema } from '@vehicles-marketplace/validation';
import { useTheme, rnStyle } from '@vehicles-marketplace/ui-mobile';
import { apiClient } from '../lib/api-client';
import { useSession } from '../lib/auth-client';
import { notificationHref } from '../lib/notification-navigation';
import { nativeNotifications, registerPushNotifications } from '../lib/push-notifications';

export function MobileNotificationLink() {
  const { data: session } = useSession();
  const pathname = usePathname();
  const { tokens } = useTheme();
  const [count, setCount] = useState(0);
  const userId = session?.user.id;
  useFocusEffect(
    useCallback(() => {
      if (!userId || pathname.startsWith('/notifications')) return;
      const controller = new AbortController();
      const refresh = () => {
        if (AppState.currentState !== 'active') return;
        void apiClient
          .GET('/api/v1/notifications/unread', { signal: controller.signal })
          .then(({ data }) => {
            if (!controller.signal.aborted && data) setCount(data.unreadCount);
          })
          .catch(() => {});
      };
      refresh();
      const interval = setInterval(refresh, 30_000);
      const appState = AppState.addEventListener('change', refresh);
      return () => {
        controller.abort();
        clearInterval(interval);
        appState.remove();
      };
    }, [pathname, userId]),
  );
  if (!userId || pathname.startsWith('/notifications')) return null;
  return (
    <Link
      href="/notifications"
      accessibilityLabel={count ? `Notifications, ${count} unread` : 'Notifications'}
    >
      <Text style={rnStyle({ color: tokens.text, fontWeight: '600' })}>
        Notifications{count > 0 ? ` (${count > 99 ? '99+' : count})` : ''}
      </Text>
    </Link>
  );
}

export function MobilePushNotifications() {
  const { data: session } = useSession();
  const userId = session?.user.id;
  const router = useRouter();

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    let stopListeners: (() => void) | undefined;
    let registering = false;
    const register = () => {
      if (registering) return;
      registering = true;
      void registerPushNotifications(false, controller.signal)
        .catch(() => {})
        .finally(() => {
          registering = false;
        });
    };
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') register();
    });
    register();
    void nativeNotifications()
      .then(async (module) => {
        if (!module || controller.signal.aborted) return;
        const open = (data: Record<string, unknown> | undefined) => {
          if (!data || data.userId !== userId || typeof data.notificationId !== 'string') return;
          const payload = NotificationPayloadSchema.safeParse(data);
          if (!payload.success) return;
          void apiClient
            .PATCH('/api/v1/notifications/{id}/read', {
              params: { path: { id: data.notificationId } },
            })
            .catch(() => {});
          router.push(notificationHref(payload.data) ?? '/notifications');
        };
        const response = module.addNotificationResponseReceivedListener(({ notification }) => {
          open(notification.request.content.data);
          void module.clearLastNotificationResponseAsync();
        });
        const token = module.addPushTokenListener(register);
        stopListeners = () => {
          response.remove();
          token.remove();
        };
        const last = module.getLastNotificationResponse();
        if (last && !controller.signal.aborted) {
          open(last.notification.request.content.data);
          await module.clearLastNotificationResponseAsync();
        }
      })
      .catch(() => {});
    return () => {
      controller.abort();
      appState.remove();
      stopListeners?.();
    };
  }, [router, userId]);
  return null;
}
