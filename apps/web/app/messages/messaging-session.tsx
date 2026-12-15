'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useSession } from '../_lib/auth-client';

function subscribe(listener: () => void) {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}

export function useMessagingVisible() {
  return useSyncExternalStore(
    subscribe,
    () => !document.hidden,
    () => false,
  );
}

export function MessagingSession({
  children,
  loginLabel = 'Log in to view messages',
}: {
  children: (user: { id: string; emailVerified: boolean }) => React.ReactNode;
  loginLabel?: string;
}) {
  const { data: session, isPending } = useSession();
  if (isPending) return <p role="status">Loading account…</p>;
  if (!session)
    return (
      <Link href="/login" className="underline">
        {loginLabel}
      </Link>
    );
  return children(session.user);
}
