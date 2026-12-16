import { Link } from 'expo-router';
import { Pressable, ScrollView, Text } from 'react-native';
import { useConversationInbox } from '@vehicles-marketplace/api-client/messaging';
import { Button, rnStyle, useTheme } from '@vehicles-marketplace/ui-mobile';
import { apiClient } from '../../lib/api-client';
import { useSession } from '../../lib/auth-client';
import { useChatActive } from '../../lib/messaging';

export default function MessagesPage() {
  const { data: session, isPending } = useSession();
  if (isPending) return <Text>Loading account…</Text>;
  if (!session) return <Link href="/login">Log in to view messages</Link>;
  return <Inbox key={session.user.id} />;
}

function Inbox() {
  const { tokens } = useTheme();
  const active = useChatActive();
  const { items, error, retry } = useConversationInbox(apiClient, active);
  return (
    <ScrollView
      style={rnStyle({ backgroundColor: tokens.background })}
      contentContainerStyle={rnStyle({ padding: 16, gap: 12 })}
    >
      <Link
        href="/viewings"
        style={rnStyle({ color: tokens.text, textDecorationLine: 'underline' })}
      >
        My Viewings
      </Link>
      <Link
        href={{ pathname: '/viewings', params: { role: 'seller' } }}
        style={rnStyle({ color: tokens.text, textDecorationLine: 'underline' })}
      >
        Viewing Calendar
      </Link>
      {error && (
        <>
          <Text accessibilityRole="alert" style={rnStyle({ color: tokens.text })}>
            {error}
          </Text>
          <Button onPress={retry}>Retry</Button>
        </>
      )}
      {!items && !error && (
        <Text style={rnStyle({ color: tokens.text })}>Loading conversations…</Text>
      )}
      {items?.length === 0 && (
        <Text style={rnStyle({ color: tokens.text })}>
          Open a vehicle listing to message its seller.
        </Text>
      )}
      {items?.map((conversation) => (
        <Link
          asChild
          key={conversation.id}
          href={{ pathname: '/messages/[id]', params: { id: conversation.id } }}
        >
          <Pressable
            accessibilityRole="link"
            style={rnStyle({
              gap: 4,
              padding: 16,
              borderRadius: 12,
              backgroundColor: tokens.surface,
            })}
          >
            <Text style={rnStyle({ color: tokens.text, fontSize: 16, fontWeight: '600' })}>
              {conversation.listingTitle}
            </Text>
            <Text numberOfLines={1} style={rnStyle({ color: tokens.textMuted })}>
              {conversation.participantName} ·{' '}
              {conversation.lastMessage?.body ||
                (conversation.lastMessage ? 'Photo' : 'No messages yet')}
            </Text>
            {conversation.unreadCount > 0 && (
              <Text style={rnStyle({ color: tokens.text })}>{conversation.unreadCount} unread</Text>
            )}
          </Pressable>
        </Link>
      ))}
    </ScrollView>
  );
}
