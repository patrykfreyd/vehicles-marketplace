import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Link, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import {
  Image as WebImage,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  createArrangementActions,
  messageAttachmentUrl,
  useConversation,
} from '@vehicles-marketplace/api-client/messaging';
import { Button, rnStyle, showToast, useTheme } from '@vehicles-marketplace/ui-mobile';
import { trackRecommendation } from '@vehicles-marketplace/api-client';
import {
  MAX_MESSAGE_IMAGE_BYTES,
  MAX_MESSAGE_LENGTH,
  MESSAGE_TEMPLATES,
  RecommendationQuerySchema,
  type RecommendationContext,
} from '@vehicles-marketplace/validation';
import { API_URL, apiClient } from '../../lib/api-client';
import { track } from '../../lib/analytics';
import { ReportButton, BlockUserButton } from '../../components/moderation-actions';
import { ArrangementControls, OfferCard, ViewingCard } from '../../components/arrangements';
import { useSession } from '../../lib/auth-client';
import { appendPickedImage } from '../../lib/image-form';
import { chatConnection, useChatActive } from '../../lib/messaging';

export default function ConversationPage() {
  const params = useLocalSearchParams<{ id: string; intent?: string }>();
  const { id, intent } = params;
  const { data: session, isPending } = useSession();
  if (isPending) return <Text>Loading account…</Text>;
  if (!session) return <Link href="/login">Log in to view messages</Link>;
  return (
    <Conversation
      key={`${id}:${session.user.id}`}
      id={id}
      intent={intent}
      recommendation={RecommendationQuerySchema.safeParse(params).data}
      user={session.user}
    />
  );
}

function MessagePhoto({
  uri,
  headers,
  onLoad,
}: {
  uri: string;
  headers?: Record<string, string>;
  onLoad: () => void;
}) {
  const style = rnStyle({ width: 210, height: 160, borderRadius: 8 });
  if (Platform.OS === 'web') {
    return (
      <WebImage
        source={{ uri }}
        crossOrigin="use-credentials"
        accessibilityLabel="Photo attachment"
        resizeMode="contain"
        style={style}
        onLoad={onLoad}
      />
    );
  }
  if (!headers) return null;
  return (
    <Image
      source={{ uri, headers }}
      accessibilityLabel="Photo attachment"
      contentFit="contain"
      cachePolicy="none"
      style={style}
      onLoad={onLoad}
    />
  );
}

function Conversation({
  id,
  intent,
  recommendation,
  user,
}: {
  id: string;
  intent?: string;
  recommendation?: RecommendationContext;
  user: { id: string; emailVerified: boolean };
}) {
  const { tokens } = useTheme();
  const active = useChatActive();
  const chat = useConversation(apiClient, chatConnection, id, user.id, active);
  const [body, setBody] = useState('');
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset>();
  const [sending, setSending] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [locallyBlocked, setLocallyBlocked] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const latest = chat.thread?.items.at(-1)?.id;
  useEffect(() => {
    if (!latest) return;
    const frame = requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: true }));
    return () => cancelAnimationFrame(frame);
  }, [latest]);

  async function pickPhoto() {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      });
      const asset = result.assets?.[0];
      if (!asset) return;
      if ((asset.fileSize ?? asset.file?.size ?? 0) > MAX_MESSAGE_IMAGE_BYTES) {
        showToast('error', 'Choose a photo smaller than 10 MB.');
        return;
      }
      setPhoto(asset);
    } catch {
      showToast('error', 'Unable to open your photos.');
    }
  }

  async function send() {
    if (sending || (!body.trim() && !photo)) return;
    setSending(true);
    try {
      let form: FormData | undefined;
      if (photo) {
        form = new FormData();
        form.append('body', body);
        appendPickedImage(form, 'attachments', photo, 'message-photo');
      }
      const safetyWarning = await chat.send(body, form);
      if (safetyWarning)
        showToast('warning', 'Stay safe', { description: safetyWarning, durationMs: 8000 });
      if (chat.thread?.conversation.role === 'buyer')
        trackRecommendation(
          track,
          'RECOMMENDATION_ENQUIRY',
          recommendation,
          { listingId: chat.thread.conversation.listingId },
          { conversationId: id, action: 'message' },
        );
      setBody('');
      setPhoto(undefined);
    } catch (failure) {
      showToast(
        'error',
        failure instanceof Error ? failure.message : 'Unable to send your message.',
      );
    } finally {
      setSending(false);
    }
  }

  async function draft() {
    setDrafting(true);
    try {
      const suggestion = await chat.draft();
      setBody((text) => text || suggestion);
    } catch (failure) {
      showToast('error', failure instanceof Error ? failure.message : 'Unable to draft a reply.');
    } finally {
      setDrafting(false);
    }
  }

  if (!chat.thread) {
    return (
      <View style={rnStyle({ padding: 16, gap: 12, backgroundColor: tokens.background, flex: 1 })}>
        <Link href="/messages" style={rnStyle({ color: tokens.text })}>
          Messages
        </Link>
        <Text style={rnStyle({ color: tokens.text })}>{chat.error || 'Loading conversation…'}</Text>
        {chat.error && <Button onPress={chat.retry}>Retry</Button>}
      </View>
    );
  }

  const { conversation, items, nextCursor } = chat.thread;
  const blocked = locallyBlocked || conversation.blocked;
  const arrange = user.emailVerified && !blocked ? chat.arrange : undefined;
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={rnStyle({ backgroundColor: tokens.background, flex: 1, padding: 16, gap: 10 })}
    >
      <View style={rnStyle({ gap: 4 })}>
        <Link href="/messages" style={rnStyle({ color: tokens.text })}>
          Messages
        </Link>
        <Text
          accessibilityRole="header"
          style={rnStyle({ color: tokens.text, fontSize: 22, fontWeight: '600' })}
        >
          {conversation.participantName}
        </Text>
        <Link
          href={{ pathname: '/listings/[id]', params: { id: conversation.listingId } }}
          style={rnStyle({ color: tokens.textMuted, textDecorationLine: 'underline' })}
        >
          {conversation.listingTitle}
        </Link>
        {conversation.participantId && (
          <View style={rnStyle({ flexDirection: 'row', flexWrap: 'wrap' })}>
            <ReportButton
              entityType="USER"
              entityId={conversation.participantId}
              label="Report user"
            />
            <BlockUserButton
              userId={conversation.participantId}
              onBlocked={() => setLocallyBlocked(true)}
            />
          </View>
        )}
      </View>
      <ScrollView
        ref={scroll}
        style={rnStyle({ flex: 1 })}
        contentContainerStyle={rnStyle({ gap: 10 })}
        keyboardShouldPersistTaps="handled"
      >
        {nextCursor && (
          <Button variant="secondary" onPress={chat.loadOlder} disabled={chat.loadingOlder}>
            Load older messages
          </Button>
        )}
        {chat.error && (
          <Text accessibilityRole="alert" style={rnStyle({ color: tokens.text })}>
            {chat.error}
          </Text>
        )}
        {!items.length && (
          <Text style={rnStyle({ color: tokens.textMuted })}>No messages yet.</Text>
        )}
        {items.map((message) => {
          const own =
            conversation.role === 'seller'
              ? message.senderId !== conversation.participantId
              : message.senderId === user.id;
          if (message.offer || message.viewingRequest)
            return (
              <View
                key={message.id}
                style={rnStyle({ alignSelf: own ? 'flex-end' : 'flex-start', maxWidth: '96%' })}
              >
                {message.offer && (
                  <OfferCard offer={message.offer} role={conversation.role} submit={arrange} />
                )}
                {message.viewingRequest && (
                  <ViewingCard
                    viewing={message.viewingRequest}
                    role={conversation.role}
                    submit={arrange}
                  />
                )}
                {!own && conversation.participantId && (
                  <ReportButton entityType="MESSAGE" entityId={message.id} label="Report message" />
                )}
              </View>
            );
          return (
            <View
              key={message.id}
              style={rnStyle({
                alignSelf: own ? 'flex-end' : 'flex-start',
                maxWidth: '88%',
                padding: 10,
                gap: 6,
                borderRadius: 12,
                backgroundColor: own ? tokens.background : tokens.surface,
                borderWidth: 1,
                borderColor: tokens.border,
              })}
            >
              {!!message.body && (
                <Text selectable style={rnStyle({ color: tokens.text })}>
                  {message.body}
                </Text>
              )}
              {message.attachments.map(({ id: attachmentId }) => (
                <MessagePhoto
                  key={attachmentId}
                  uri={messageAttachmentUrl(API_URL, id, attachmentId)}
                  headers={chat.headers}
                  onLoad={() => {
                    if (message.id === latest) scroll.current?.scrollToEnd();
                  }}
                />
              ))}
              <Text style={rnStyle({ color: tokens.textMuted, fontSize: 12 })}>
                {new Date(message.createdAt).toLocaleString('en-GB', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
                {own && message.readAt ? ' · Read' : ''}
              </Text>
              {!own && conversation.participantId && (
                <ReportButton entityType="MESSAGE" entityId={message.id} label="Report message" />
              )}
            </View>
          );
        })}
      </ScrollView>
      {conversation.role === 'buyer' && arrange && (
        <ArrangementControls
          actions={createArrangementActions(id)}
          submit={async (command) => {
            const result = await arrange(command);
            if (command.type === 'viewing')
              track('VIEWING_REQUESTED', {
                listingId: conversation.listingId,
                properties: { conversationId: id },
              });
            if (command.type === 'viewing' || command.type === 'offer')
              trackRecommendation(
                track,
                'RECOMMENDATION_ENQUIRY',
                recommendation,
                { listingId: conversation.listingId },
                { conversationId: id, action: command.type },
              );
            return result;
          }}
          initialInput={intent === 'offer' ? 'price' : intent === 'viewing' ? 'time' : undefined}
        />
      )}
      {chat.typing && (
        <Text accessibilityLiveRegion="polite" style={rnStyle({ color: tokens.textMuted })}>
          {conversation.participantName} is typing…
        </Text>
      )}
      {blocked ? (
        <Link href="/blocked-users" style={rnStyle({ color: tokens.text })}>
          Messaging unavailable. Manage blocked users.
        </Link>
      ) : user.emailVerified ? (
        <View style={rnStyle({ gap: 8 })}>
          {conversation.role === 'buyer' && !body.trim() && (
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="always"
              contentContainerStyle={rnStyle({ gap: 8 })}
            >
              {MESSAGE_TEMPLATES.map((template) => (
                <Button
                  key={template}
                  variant="secondary"
                  disabled={sending}
                  onPress={() => setBody(template)}
                >
                  {template}
                </Button>
              ))}
            </ScrollView>
          )}
          {conversation.role === 'seller' && (
            <Button
              variant="secondary"
              disabled={sending || drafting || !!body.trim()}
              onPress={draft}
            >
              {drafting ? 'Drafting…' : 'Suggest a reply'}
            </Button>
          )}
          <TextInput
            accessibilityLabel="Message"
            placeholder="Message"
            placeholderTextColor={tokens.textMuted}
            value={body}
            maxLength={MAX_MESSAGE_LENGTH}
            editable={!sending}
            multiline
            onChangeText={(value) => {
              setBody(value);
              chat.notifyTyping();
            }}
            style={rnStyle({
              color: tokens.text,
              backgroundColor: tokens.surface,
              borderWidth: 1,
              borderColor: tokens.border,
              borderRadius: 8,
              minHeight: 56,
              maxHeight: 130,
              padding: 10,
            })}
          />
          <View style={rnStyle({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 })}>
            <Button variant="secondary" disabled={sending} onPress={pickPhoto}>
              Attach photo
            </Button>
            {photo && (
              <Button variant="secondary" disabled={sending} onPress={() => setPhoto(undefined)}>
                Remove photo
              </Button>
            )}
            <Button disabled={sending || drafting || (!body.trim() && !photo)} onPress={send}>
              {sending ? 'Sending…' : 'Send'}
            </Button>
          </View>
        </View>
      ) : (
        <Text style={rnStyle({ color: tokens.text })}>Verify your email to send a message.</Text>
      )}
    </KeyboardAvoidingView>
  );
}
