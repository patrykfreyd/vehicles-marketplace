import { Link, Stack, useLocalSearchParams } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { groupViewings, useViewings } from '@vehicles-marketplace/api-client/messaging';
import { Button, rnStyle, useTheme } from '@vehicles-marketplace/ui-mobile';
import type { ConversationRole } from '@vehicles-marketplace/validation';
import { ViewingCard } from '../components/arrangements';
import { apiClient } from '../lib/api-client';
import { useSession } from '../lib/auth-client';
import { useChatActive } from '../lib/messaging';

export default function ViewingsPage() {
  const params = useLocalSearchParams<{ role?: string; viewingRequestId?: string }>();
  const role = params.role === 'seller' ? 'seller' : 'buyer';
  const { data: session, isPending } = useSession();
  if (isPending) return <Text>Loading account…</Text>;
  if (!session) return <Link href="/login">Log in to view your viewings</Link>;
  return (
    <>
      <Stack.Screen options={{ title: role === 'seller' ? 'Viewing Calendar' : 'My Viewings' }} />
      <ViewingList
        key={`${session.user.id}:${role}`}
        role={role}
        selectedId={params.viewingRequestId}
        verified={session.user.emailVerified}
      />
    </>
  );
}

function ViewingList({
  role,
  selectedId,
  verified,
}: {
  role: ConversationRole;
  selectedId?: string;
  verified: boolean;
}) {
  const { tokens } = useTheme();
  const active = useChatActive();
  const { items, error, retry, submit } = useViewings(apiClient, role, active);
  return (
    <ScrollView
      style={rnStyle({ backgroundColor: tokens.background })}
      contentContainerStyle={rnStyle({ padding: 16, gap: 16 })}
    >
      <Link
        href={
          role === 'seller' ? '/viewings' : { pathname: '/viewings', params: { role: 'seller' } }
        }
        style={rnStyle({ color: tokens.text, textDecorationLine: 'underline' })}
      >
        {role === 'seller' ? 'My Viewings' : 'Viewing Calendar'}
      </Link>
      {error && (
        <>
          <Text accessibilityRole="alert" style={rnStyle({ color: tokens.error })}>
            {error}
          </Text>
          <Button onPress={retry}>Retry</Button>
        </>
      )}
      {!items && !error && <Text style={rnStyle({ color: tokens.text })}>Loading viewings…</Text>}
      {items?.length === 0 && <Text style={rnStyle({ color: tokens.text })}>No viewings yet.</Text>}
      {selectedId && items && !items.some(({ viewing }) => viewing.id === selectedId) && (
        <Text style={rnStyle({ color: tokens.text })}>This viewing is unavailable.</Text>
      )}
      {items &&
        groupViewings(items, selectedId).map(([day, entries]) => (
          <View key={day} style={rnStyle({ gap: 10 })}>
            <Text
              accessibilityRole="header"
              style={rnStyle({ color: tokens.text, fontWeight: '600', fontSize: 18 })}
            >
              {day}
            </Text>
            {entries.map(({ viewing, listingTitle, participantName }) => (
              <View key={viewing.id} style={rnStyle({ gap: 6 })}>
                <Link
                  href={{ pathname: '/messages/[id]', params: { id: viewing.conversationId } }}
                  style={rnStyle({ color: tokens.text, textDecorationLine: 'underline' })}
                >
                  {listingTitle} · {participantName}
                </Link>
                <ViewingCard viewing={viewing} role={role} submit={verified ? submit : undefined} />
              </View>
            ))}
          </View>
        ))}
    </ScrollView>
  );
}
