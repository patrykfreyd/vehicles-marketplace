'use client';

import Link from 'next/link';
import { useConversationInbox } from '@vehicles-marketplace/api-client/messaging';
import { Button } from '@vehicles-marketplace/ui-web';
import { apiClient } from '../_lib/api-client';
import { MessagingSession, useMessagingVisible } from './messaging-session';

export default function MessagesPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-8">
      <Link href="/" className="underline">
        Home
      </Link>
      <h1 className="text-3xl font-semibold">Messages</h1>
      <MessagingSession>
        {(user) => (
          <>
            <nav className="flex flex-wrap gap-4" aria-label="Viewings">
              <Link href="/viewings" className="underline">
                My Viewings
              </Link>
              <Link href="/viewings?role=seller" className="underline">
                Viewing Calendar
              </Link>
            </nav>
            <Inbox key={user.id} />
          </>
        )}
      </MessagingSession>
    </main>
  );
}

function Inbox() {
  const active = useMessagingVisible();
  const { items, error, retry } = useConversationInbox(apiClient, active);
  return (
    <>
      {error && (
        <div role="alert">
          <p>{error}</p>
          <Button variant="secondary" onClick={retry}>
            Retry
          </Button>
        </div>
      )}
      {!items && !error && <p role="status">Loading conversations…</p>}
      {items?.length === 0 && <p>Open a vehicle listing to message its seller.</p>}
      <ul className="divide-y rounded-xl border">
        {items?.map((conversation) => (
          <li key={conversation.id}>
            <Link
              className="block space-y-1 p-4 hover:bg-surfaceRaised"
              href={`/messages/${conversation.id}`}
            >
              <span className="block font-semibold">{conversation.listingTitle}</span>
              <span className="block truncate text-sm text-textMuted">
                {conversation.participantName} ·{' '}
                {conversation.lastMessage?.body ||
                  (conversation.lastMessage ? 'Photo' : 'No messages yet')}
              </span>
              {conversation.unreadCount > 0 && (
                <span className="block text-sm font-semibold">
                  {conversation.unreadCount} unread
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
