import { Link } from 'expo-router';
import { Text, View } from 'react-native';
import type { TextStyle } from 'react-native';
import { createHealthCheck } from '@vehicles-marketplace/validation';
import { Button } from '@vehicles-marketplace/ui-mobile';
import { buildHealthMessage } from '../lib/health-message';
import { signOut, useSession } from '../lib/auth-client';
import { CompareLink } from '../components/compare-selection';
import { unregisterPushNotifications } from '../lib/push-notifications';

const containerStyle = {
  flex: 1,
  alignItems: 'center' as const,
  justifyContent: 'center' as const,
  padding: 16,
  gap: 8,
};

// `as TextStyle` (not `satisfies`) — the object structurally matches the
// style props Text actually accepts, but react-native@0.87's generated
// TextStyle type is a deeply nested Omit<...> intersection that false-
// positives on excess-property checking against a fresh object literal.
const titleStyle = {
  fontSize: 20,
  fontWeight: '600',
  marginBottom: 8,
} as TextStyle;

export default function HomeScreen() {
  const health = createHealthCheck();
  const { data: session } = useSession();

  return (
    <View style={containerStyle}>
      <Text style={titleStyle}>Vehicles Marketplace</Text>
      <Text>{buildHealthMessage(health)}</Text>
      <Link href="/discover">Discover cars</Link>
      <Link href="/search">Search cars</Link>
      <Link href="/ai-search">AI Search</Link>
      <Link href="/car-finder">AI Car Finder</Link>
      <Link
        href={{
          pathname: '/sell/[listingId]/[step]',
          params: { listingId: 'new', step: 'vehicle' },
        }}
      >
        Sell a car
      </Link>
      {session ? <Link href="/my-adverts">My Adverts</Link> : null}
      {session ? <Link href="/dealers">Dealer dashboard</Link> : null}
      <CompareLink always />
      {session ? <Link href="/saved">My Garage</Link> : null}
      {session ? <Link href="/blocked-users">Blocked users</Link> : null}
      <Link href="/support">Moderation support</Link>
      {session ? <Link href="./verify-phone">Verify mobile number</Link> : null}
      <Link href="/dev-components" style={{ marginTop: 12, color: '#2151FF' } as TextStyle}>
        Component demo
      </Link>
      {session ? (
        <>
          <Text>Logged in as {session.user.email}</Text>
          <Button
            variant="secondary"
            onPress={() => {
              void unregisterPushNotifications()
                .catch(() => {})
                .then(() => signOut());
            }}
          >
            Log out
          </Button>
        </>
      ) : (
        <>
          <Link href="/login" style={{ color: '#2151FF' } as TextStyle}>
            Log in
          </Link>
          <Link href="/register" style={{ color: '#2151FF' } as TextStyle}>
            Create an account
          </Link>
        </>
      )}
    </View>
  );
}
