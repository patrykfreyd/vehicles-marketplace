'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button, Card, showToast } from '@vehicles-marketplace/ui-web';
import { apiClient } from '../_lib/api-client';
import { useSession } from '../_lib/auth-client';
import { BlockedUserSchema } from '@vehicles-marketplace/validation';
import type { z } from 'zod';

function BlockedUsers() {
  const [rows, setRows] = useState<z.infer<typeof BlockedUserSchema>[]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    apiClient
      .GET('/api/v1/users/me/blocked', { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (data) setRows(data);
        else setError(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [attempt]);
  async function unblock(id: string) {
    setBusy(id);
    try {
      const { data } = await apiClient.DELETE('/api/v1/users/{id}/block', {
        params: { path: { id } },
      });
      if (!data) throw new Error();
      setRows((previous) => previous?.filter((row) => row.id !== id));
      showToast('success', 'User unblocked.');
    } catch {
      showToast('error', 'Unable to unblock user.');
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <>
      {error ? (
        <div role="alert">
          Unable to load blocked users.{' '}
          <Button
            onClick={() => {
              setError(false);
              setAttempt(attempt + 1);
            }}
          >
            Retry
          </Button>
        </div>
      ) : !rows ? (
        <p role="status">Loading blocked users...</p>
      ) : !rows.length ? (
        <p>You have no blocked users.</p>
      ) : (
        rows.map((row) => (
          <Card key={row.id} className="flex items-center justify-between gap-4 p-4">
            <span>
              {row.displayName || 'Marketplace user'}{' '}
              <small className="block text-textMuted">
                Blocked {new Date(row.createdAt).toLocaleDateString('en-GB')}
              </small>
            </span>
            <Button
              variant="secondary"
              disabled={!!busy}
              loading={busy === row.id}
              onClick={() => void unblock(row.id)}
            >
              Unblock
            </Button>
          </Card>
        ))
      )}
    </>
  );
}

export default function Page() {
  const { data, isPending } = useSession();
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6">
      <Link href="/" className="underline">
        Home
      </Link>
      <h1 className="text-2xl font-semibold">Blocked users</h1>
      <p className="text-sm text-textMuted">
        Manage the people whose messages and listings you have blocked.
      </p>
      {isPending ? (
        <p>Loading account?</p>
      ) : data ? (
        <BlockedUsers key={data.user.id} />
      ) : (
        <Link href="/login">Log in</Link>
      )}
    </main>
  );
}
