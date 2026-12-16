'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { groupViewings, useViewings } from '@vehicles-marketplace/api-client/messaging';
import { Button } from '@vehicles-marketplace/ui-web';
import type { ConversationRole } from '@vehicles-marketplace/validation';
import { ViewingCard } from '../_components/arrangements';
import { apiClient } from '../_lib/api-client';
import { MessagingSession, useMessagingVisible } from '../messages/messaging-session';

export default function ViewingsPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-8">
      <Link href="/messages" className="underline">
        Messages
      </Link>
      <Suspense fallback={<p role="status">Loading viewings…</p>}>
        <ViewingsRoute />
      </Suspense>
    </main>
  );
}

function ViewingsRoute() {
  const query = useSearchParams();
  const role = query.get('role') === 'seller' ? 'seller' : 'buyer';
  const selectedId = query.get('viewingRequestId') ?? undefined;
  return (
    <>
      <h1 className="text-3xl font-semibold">
        {role === 'seller' ? 'Viewing Calendar' : 'My Viewings'}
      </h1>
      <Link href={role === 'seller' ? '/viewings' : '/viewings?role=seller'} className="underline">
        {role === 'seller' ? 'My Viewings' : 'Viewing Calendar'}
      </Link>
      <MessagingSession loginLabel="Log in to view your viewings">
        {(user) => (
          <ViewingList
            key={`${user.id}:${role}`}
            role={role}
            selectedId={selectedId}
            verified={user.emailVerified}
          />
        )}
      </MessagingSession>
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
  const active = useMessagingVisible();
  const { items, error, retry, submit } = useViewings(apiClient, role, active);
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
      {!items && !error && <p role="status">Loading viewings…</p>}
      {items?.length === 0 && <p>No viewings yet.</p>}
      {selectedId && items && !items.some(({ viewing }) => viewing.id === selectedId) && (
        <p>This viewing is unavailable.</p>
      )}
      {items &&
        groupViewings(items, selectedId).map(([day, entries]) => (
          <section key={day} className="space-y-3">
            <h2 className="text-lg font-semibold">{day}</h2>
            <ul className="space-y-3">
              {entries.map(({ viewing, listingTitle, participantName }) => (
                <li key={viewing.id} className="space-y-2">
                  <Link
                    className="font-medium underline"
                    href={`/messages/${encodeURIComponent(viewing.conversationId)}`}
                  >
                    {listingTitle} · {participantName}
                  </Link>
                  <ViewingCard
                    viewing={viewing}
                    role={role}
                    submit={verified ? submit : undefined}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
    </>
  );
}
