import {
  ThemeProvider,
  ToastHost,
  Spinner,
  rnStyle,
  useTheme,
} from '@vehicles-marketplace/ui-mobile';
import { Link, Stack, usePathname } from 'expo-router';
import { useEffect } from 'react';
import { AppState, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSession } from '../lib/auth-client';
import { analytics } from '../lib/analytics';
import { CompareProvider } from '../components/compare-selection';
import {
  MobileNotificationLink,
  MobilePushNotifications,
} from '../components/notification-navigation';

/**
 * plans/07-authentication-authorization.md §7: "Session restoration on app
 * launch reads the stored token and revalidates it against the API before
 * rendering any authenticated screen." `useSession()`'s `isPending` is that
 * revalidation in flight — this gate is what keeps a cold restart from
 * flashing a logged-out screen (or the wrong screen) before it resolves.
 */
function SessionGate({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  const { data, isPending } = useSession();
  const userId = data?.user.id ?? null;
  useEffect(() => {
    if (!isPending) void analytics.identify(userId);
  }, [isPending, userId]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void analytics.flush();
    });
    return () => subscription.remove();
  }, []);

  if (isPending) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: tokens.background,
        }}
      >
        <Spinner />
      </View>
    );
  }

  return <>{children}</>;
}

function HeaderLinks() {
  const { data: session } = useSession();
  const pathname = usePathname();
  const { tokens } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      {session && !pathname.startsWith('/messages') && (
        <Link href="/messages">
          <Text style={rnStyle({ color: tokens.text, fontWeight: '600' })}>Messages</Text>
        </Link>
      )}
      <MobileNotificationLink />
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <CompareProvider>
          <SessionGate>
            <Stack screenOptions={{ headerRight: () => <HeaderLinks /> }}>
              <Stack.Screen
                name="messages/index"
                options={{ title: 'Messages', headerRight: undefined }}
              />
              <Stack.Screen
                name="messages/[id]"
                options={{ title: 'Conversation', headerRight: undefined }}
              />
            </Stack>
            <MobilePushNotifications />
          </SessionGate>
        </CompareProvider>
        <ToastHost />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
