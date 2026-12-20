'use client';

import Link from 'next/link';
import { Button } from '@vehicles-marketplace/ui-web';
import { authClient, useSession } from '../_lib/auth-client';
import { CompareLink } from './compare-selection';
import { NotificationLink } from './notification-link';

export function HomeAccount() {
  const { data: session } = useSession();
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Link href="/ai-search" className="underline">
        AI Search
      </Link>
      <CompareLink always />
      <Link href="/support" className="underline">
        Moderation support
      </Link>
      {session ? (
        <>
          <NotificationLink key={session.user.id} userId={session.user.id} />
          <Link href="/messages" className="underline">
            Messages
          </Link>
          <Link href="/saved" className="underline">
            My Garage
          </Link>
          <Link href="/dealers" className="underline">
            Dealer dashboard
          </Link>
          <Link href="/my-adverts" className="underline">
            My Adverts
          </Link>
          <Link href="/blocked-users" className="underline">
            Blocked users
          </Link>
          <Link href="/verify-phone" className="underline">
            Verify mobile number
          </Link>
          <span className="text-sm text-textMuted">Signed in as {session.user.email}</span>
          <Button variant="secondary" onClick={() => void authClient.signOut()}>
            Log out
          </Button>
        </>
      ) : (
        <>
          <Link href="/login" className="underline">
            Log in
          </Link>
          <Link href="/register" className="underline">
            Create an account
          </Link>
        </>
      )}
    </div>
  );
}
