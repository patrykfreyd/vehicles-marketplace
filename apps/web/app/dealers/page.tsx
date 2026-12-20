'use client';

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import { Button, Card, Input } from '@vehicles-marketplace/ui-web';
import { DealerMembershipSchema, DealerInvitationSchema } from '@vehicles-marketplace/validation';
import { checked, errorMessage } from '@vehicles-marketplace/advert-wizard';
import { apiClient } from '../_lib/api-client';
import { useSession } from '../_lib/auth-client';
import type { z } from 'zod';

export default function DealerAccounts() {
  const { data: session, isPending } = useSession();
  const [memberships, setMemberships] = useState<z.infer<typeof DealerMembershipSchema>[]>([]);
  const [invitations, setInvitations] = useState<z.infer<typeof DealerInvitationSchema>[]>([]);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    const [members, invites] = await Promise.all([
      apiClient.GET('/api/v1/dealers/me'),
      apiClient.GET('/api/v1/dealers/invitations'),
    ]);
    setMemberships(DealerMembershipSchema.array().parse(checked(members)));
    setInvitations(DealerInvitationSchema.array().parse(checked(invites)));
  }, []);
  useEffect(() => {
    if (session)
      void Promise.resolve()
        .then(refresh)
        .catch((error) => setError(errorMessage(error)));
  }, [session, refresh]);
  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      checked(await apiClient.POST('/api/v1/dealers', { body: { businessName: name } }));
      setName('');
      await refresh();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  async function accept(invitationId: string) {
    setBusy(true);
    setError('');
    try {
      checked(
        await apiClient.POST('/api/v1/dealers/invitations/{invitationId}/accept', {
          params: { path: { invitationId } },
        }),
      );
      await refresh();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <h1 className="text-3xl font-semibold">Dealer dashboard</h1>
      {isPending ? (
        <p>Loading account...</p>
      ) : !session ? (
        <Link href="/login" className="underline">
          Sign in to manage your dealership
        </Link>
      ) : (
        <>
          {error && (
            <p role="alert" className="text-error">
              {error}
            </p>
          )}
          {memberships.map((member) => (
            <Card key={member.dealerId} className="p-5 flex flex-wrap justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">{member.businessName}</h2>
                <p className="text-textMuted">{member.role}</p>
              </div>
              <Link className="underline" href={'/dealers/' + member.dealerId + '/manage'}>
                Manage dealership
              </Link>
            </Card>
          ))}
          {invitations.map((invite) => (
            <Card key={invite.id} className="p-5 space-y-3">
              <p>
                Invitation to join {invite.businessName} as {invite.role.toLowerCase()}
              </p>
              <Button disabled={busy} onClick={() => void accept(invite.id)}>
                Accept invitation
              </Button>
            </Card>
          ))}
          <Card className="p-5 space-y-3">
            <h2 className="text-xl font-semibold">Create a dealership</h2>
            <form onSubmit={create} className="flex flex-wrap items-end gap-3">
              <label className="grid gap-1 flex-1">
                Registered business name
                <Input
                  required
                  minLength={2}
                  maxLength={200}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <Button type="submit" loading={busy}>
                Create dealer account
              </Button>
            </form>
          </Card>
        </>
      )}
    </main>
  );
}
