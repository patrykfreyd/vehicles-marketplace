'use client';

import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  createArrangementActions,
  messageAttachmentUrl,
  useConversation,
} from '@vehicles-marketplace/api-client/messaging';
import { Button, showToast } from '@vehicles-marketplace/ui-web';
import { trackRecommendation } from '@vehicles-marketplace/api-client';
import {
  MAX_MESSAGE_IMAGE_BYTES,
  MAX_MESSAGE_LENGTH,
  MESSAGE_TEMPLATES,
  RecommendationQuerySchema,
} from '@vehicles-marketplace/validation';
import { API_URL, apiClient } from '../../_lib/api-client';
import { track } from '../../_lib/analytics';
import { ReportButton, BlockUserButton } from '../../_components/moderation-actions';
import { ArrangementControls, OfferCard, ViewingCard } from '../../_components/arrangements';
import { MessagingSession, useMessagingVisible } from '../messaging-session';

const connection = { apiUrl: API_URL };

export default function ConversationPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <main className="mx-auto max-w-3xl space-y-4 px-4 py-8">
      <Link href="/messages" className="underline">
        Messages
      </Link>
      <MessagingSession>
        {(user) => (
          <Suspense fallback={<p role="status">Loading conversation…</p>}>
            <Conversation key={`${id}:${user.id}`} id={id} user={user} />
          </Suspense>
        )}
      </MessagingSession>
    </main>
  );
}

function Conversation({ id, user }: { id: string; user: { id: string; emailVerified: boolean } }) {
  const active = useMessagingVisible();
  const params = useSearchParams();
  const intent = params.get('intent');
  const recommendation = RecommendationQuerySchema.safeParse(Object.fromEntries(params)).data;
  const chat = useConversation(apiClient, connection, id, user.id, active);
  const [body, setBody] = useState('');
  const [photo, setPhoto] = useState<File>();
  const [sending, setSending] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [locallyBlocked, setLocallyBlocked] = useState(false);
  const end = useRef<HTMLLIElement>(null);
  const latest = chat.thread?.items.at(-1)?.id;
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [latest]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || (!body.trim() && !photo)) return;
    setSending(true);
    try {
      const form = photo ? new FormData() : undefined;
      form?.append('body', body);
      if (photo) form?.append('attachments', photo);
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

  if (!chat.thread)
    return chat.error ? (
      <div role="alert">
        <p>{chat.error}</p>
        <Button variant="secondary" onClick={chat.retry}>
          Retry
        </Button>
      </div>
    ) : (
      <p role="status">Loading conversation…</p>
    );
  const { conversation, items, nextCursor } = chat.thread;
  const blocked = locallyBlocked || conversation.blocked;
  const arrange = user.emailVerified && !blocked ? chat.arrange : undefined;
  return (
    <>
      <header>
        <h1 className="text-2xl font-semibold">{conversation.participantName}</h1>
        <Link href={`/listings/${conversation.listingId}`} className="text-sm underline">
          {conversation.listingTitle}
        </Link>
        {conversation.participantId && (
          <div className="flex gap-2">
            <ReportButton
              entityType="USER"
              entityId={conversation.participantId}
              label="Report user"
            />
            <BlockUserButton
              userId={conversation.participantId}
              onBlocked={() => setLocallyBlocked(true)}
            />
          </div>
        )}
      </header>
      <section
        aria-label="Conversation"
        className="max-h-[55vh] min-h-40 overflow-auto rounded-xl border p-4"
      >
        {nextCursor && (
          <Button
            variant="secondary"
            onClick={() => void chat.loadOlder()}
            disabled={chat.loadingOlder}
          >
            Load older messages
          </Button>
        )}
        {chat.error && <p role="alert">{chat.error}</p>}
        {!items.length && <p className="text-sm text-textMuted">No messages yet.</p>}
        <ol className="space-y-3">
          {items.map((message) => {
            const own =
              conversation.role === 'seller'
                ? message.senderId !== conversation.participantId
                : message.senderId === user.id;
            if (message.offer || message.viewingRequest)
              return (
                <li key={message.id} className={`flex ${own ? 'justify-end' : 'justify-start'}`}>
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
                    <ReportButton
                      entityType="MESSAGE"
                      entityId={message.id}
                      label="Report message"
                    />
                  )}
                </li>
              );
            return (
              <li key={message.id} className={`flex ${own ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] space-y-2 rounded-xl p-3 ${own ? 'bg-primary text-primaryForeground' : 'bg-surfaceRaised'}`}
                >
                  {message.body && (
                    <p className="whitespace-pre-wrap break-words">{message.body}</p>
                  )}
                  {message.attachments.map((attachment) => (
                    <img
                      key={attachment.id}
                      src={messageAttachmentUrl(API_URL, id, attachment.id)}
                      crossOrigin="use-credentials"
                      alt="Photo attachment"
                      className="max-h-80 rounded-lg object-contain"
                      onLoad={() => {
                        if (message.id === latest)
                          end.current?.scrollIntoView({ block: 'nearest' });
                      }}
                    />
                  ))}
                  <div className="text-xs">
                    <time dateTime={message.createdAt}>
                      {new Date(message.createdAt).toLocaleString('en-GB', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </time>
                    {!own && conversation.participantId && (
                      <ReportButton
                        entityType="MESSAGE"
                        entityId={message.id}
                        label="Report message"
                      />
                    )}
                    {own && message.readAt && ' · Read'}
                  </div>
                </div>
              </li>
            );
          })}
          <li ref={end} aria-hidden="true" />
        </ol>
      </section>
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
        <p role="status" className="text-sm text-textMuted">
          {conversation.participantName} is typing…
        </p>
      )}
      {blocked ? (
        <p>
          Messaging is unavailable.{' '}
          <Link href="/blocked-users" className="underline">
            Manage blocked users
          </Link>
        </p>
      ) : user.emailVerified ? (
        <form onSubmit={(event) => void send(event)} className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {conversation.role === 'buyer' &&
              MESSAGE_TEMPLATES.map((template) => (
                <Button
                  key={template}
                  type="button"
                  variant="secondary"
                  disabled={sending || !!body.trim()}
                  onClick={() => setBody(template)}
                >
                  {template}
                </Button>
              ))}
            {conversation.role === 'seller' && (
              <Button
                type="button"
                variant="secondary"
                disabled={sending || drafting || !!body.trim()}
                onClick={() => void draft()}
              >
                {drafting ? 'Drafting…' : 'Suggest a reply'}
              </Button>
            )}
          </div>
          <label className="block">
            <span className="text-sm font-medium">Message</span>
            <textarea
              value={body}
              maxLength={MAX_MESSAGE_LENGTH}
              rows={3}
              disabled={sending}
              onChange={(event) => {
                setBody(event.target.value);
                chat.notifyTyping();
              }}
              className="mt-1 block w-full rounded-lg border bg-surface p-3"
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <label className="cursor-pointer text-sm underline">
              Attach photo
              <input
                aria-label="Attach photo"
                className="sr-only"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,.heic,.heif"
                disabled={sending}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file && file.size > MAX_MESSAGE_IMAGE_BYTES) {
                    showToast('error', 'Choose a photo smaller than 10 MB.');
                    return;
                  }
                  if (file) setPhoto(file);
                }}
              />
            </label>
            {photo && (
              <button
                type="button"
                className="text-sm underline"
                disabled={sending}
                onClick={() => setPhoto(undefined)}
              >
                Remove {photo.name}
              </button>
            )}
            <Button type="submit" disabled={sending || drafting || (!body.trim() && !photo)}>
              {sending ? 'Sending…' : 'Send'}
            </Button>
          </div>
        </form>
      ) : (
        <p>Verify your email to send a message.</p>
      )}
    </>
  );
}
