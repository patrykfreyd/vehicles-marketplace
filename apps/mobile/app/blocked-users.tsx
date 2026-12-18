import { useEffect, useState } from 'react';
import { Link } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { Button, Card, rnStyle, showToast, useTheme } from '@vehicles-marketplace/ui-mobile';
import { BlockedUserSchema } from '@vehicles-marketplace/validation';
import type { z } from 'zod';
import { apiClient } from '../lib/api-client';
import { useSession } from '../lib/auth-client';

function BlockedUsers() {
  const { tokens } = useTheme();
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
    <ScrollView contentContainerStyle={rnStyle({ padding: 16, gap: 12 })}>
      <Text accessibilityRole="header" style={rnStyle({ fontSize: 24, color: tokens.text })}>
        Blocked users
      </Text>
      <Text style={rnStyle({ color: tokens.textMuted })}>
        Manage the people whose messages and listings you have blocked.
      </Text>
      {error ? (
        <View>
          <Text style={rnStyle({ color: tokens.text })}>Unable to load blocked users.</Text>
          <Button
            onPress={() => {
              setError(false);
              setAttempt(attempt + 1);
            }}
          >
            Retry
          </Button>
        </View>
      ) : !rows ? (
        <Text style={rnStyle({ color: tokens.text })}>Loading blocked users...</Text>
      ) : !rows.length ? (
        <Text style={rnStyle({ color: tokens.text })}>You have no blocked users.</Text>
      ) : (
        rows.map((row) => (
          <Card key={row.id}>
            <Text style={rnStyle({ color: tokens.text, fontWeight: '600' })}>
              {row.displayName || 'Marketplace user'}
            </Text>
            <Text style={rnStyle({ color: tokens.textMuted })}>
              Blocked {new Date(row.createdAt).toLocaleDateString('en-GB')}
            </Text>
            <Button
              variant="secondary"
              disabled={!!busy}
              loading={busy === row.id}
              onPress={() => void unblock(row.id)}
            >
              Unblock
            </Button>
          </Card>
        ))
      )}
    </ScrollView>
  );
}

export default function Page() {
  const { data, isPending } = useSession();
  if (isPending) return <Text>Loading account?</Text>;
  return data ? (
    <BlockedUsers key={data.user.id} />
  ) : (
    <Link href="/login">Log in to manage blocked users</Link>
  );
}
