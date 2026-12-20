import { useCallback, useEffect, useState } from 'react';
import { Link } from 'expo-router';
import { ScrollView } from 'react-native';
import { Button, Input, rnStyle, useTheme } from '@vehicles-marketplace/ui-mobile';
import { checked, errorMessage } from '@vehicles-marketplace/advert-wizard';
import { DealerMembershipSchema, DealerInvitationSchema } from '@vehicles-marketplace/validation';
import type { z } from 'zod';
import { Copy, Panel, Alert } from '../../components/advert-wizard/shared';
import { useSession } from '../../lib/auth-client';
import { apiClient } from '../../lib/api-client';

export default function Dealers() {
  const { tokens } = useTheme();
  const { data: session } = useSession();
  const [members, setMembers] = useState<z.infer<typeof DealerMembershipSchema>[]>([]);
  const [invites, setInvites] = useState<z.infer<typeof DealerInvitationSchema>[]>([]);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    setMembers(
      DealerMembershipSchema.array().parse(checked(await apiClient.GET('/api/v1/dealers/me'))),
    );
    setInvites(
      DealerInvitationSchema.array().parse(
        checked(await apiClient.GET('/api/v1/dealers/invitations')),
      ),
    );
  }, []);
  useEffect(() => {
    if (session)
      void Promise.resolve()
        .then(refresh)
        .catch((error) => setError(errorMessage(error)));
  }, [session, refresh]);
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      await refresh();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <ScrollView
      contentContainerStyle={rnStyle({ padding: 16, gap: 14, backgroundColor: tokens.background })}
    >
      <Copy kind="title">Dealer dashboard</Copy>
      <Alert>{error}</Alert>
      {!session ? (
        <Link href="/login">Sign in</Link>
      ) : (
        <>
          {members.map((member) => (
            <Panel key={member.dealerId}>
              <Copy kind="heading">{member.businessName}</Copy>
              <Copy>{member.role}</Copy>
              <Link href={{ pathname: '/dealers/manage/[id]', params: { id: member.dealerId } }}>
                Manage dealership
              </Link>
            </Panel>
          ))}
          {invites.map((invite) => (
            <Panel key={invite.id}>
              <Copy>
                Invitation to {invite.businessName} - {invite.role}
              </Copy>
              <Button
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    checked(
                      await apiClient.POST('/api/v1/dealers/invitations/{invitationId}/accept', {
                        params: { path: { invitationId: invite.id } },
                      }),
                    );
                  })
                }
              >
                Accept invitation
              </Button>
            </Panel>
          ))}
          <Panel>
            <Copy kind="heading">Create dealership</Copy>
            <Input
              accessibilityLabel="Registered business name"
              placeholder="Registered business name"
              value={name}
              onChangeText={setName}
            />
            <Button
              disabled={busy || name.trim().length < 2}
              onPress={() =>
                void run(async () => {
                  checked(
                    await apiClient.POST('/api/v1/dealers', { body: { businessName: name } }),
                  );
                  setName('');
                })
              }
            >
              Create dealer account
            </Button>
          </Panel>
        </>
      )}
    </ScrollView>
  );
}
