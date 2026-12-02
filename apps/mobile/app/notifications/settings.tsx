import { useEffect, useState } from 'react';
import { Link, Stack } from 'expo-router';
import { Platform, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { Button, Card, rnStyle, useTheme } from '@vehicles-marketplace/ui-mobile';
import {
  NOTIFICATION_LABELS,
  NotificationScheduleSchema,
  type NotificationPreference,
  type NotificationSettings,
} from '@vehicles-marketplace/validation';
import { apiClient } from '../../lib/api-client';
import { useSession } from '../../lib/auth-client';
import { registerPushNotifications } from '../../lib/push-notifications';

const channels = [
  ['inAppEnabled', 'In-app'],
  ['pushEnabled', 'Mobile push'],
  ['emailEnabled', 'Email'],
] as const;

export default function NotificationSettingsScreen() {
  const { data: session } = useSession();
  const { tokens } = useTheme();
  return (
    <ScrollView
      style={rnStyle({ backgroundColor: tokens.background })}
      contentContainerStyle={{ padding: 16, gap: 12 }}
    >
      <Stack.Screen options={{ title: 'Notification settings' }} />
      {session ? (
        <Settings key={session.user.id} />
      ) : (
        <Link href="/login" style={rnStyle({ color: tokens.text })}>
          Log in to change your notification settings.
        </Link>
      )}
    </ScrollView>
  );
}

function Settings() {
  const { tokens } = useTheme();
  const [settings, setSettings] = useState<NotificationSettings>();
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pushStatus, setPushStatus] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void apiClient
      .GET('/api/v1/notifications/settings', { signal: controller.signal })
      .then(({ data }) => {
        if (!data) throw new Error();
        if (!controller.signal.aborted) setSettings(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFailed(true);
          setMessage('Unable to load notification settings.');
        }
      });
    return () => controller.abort();
  }, []);

  async function savePreference(preference: NotificationPreference) {
    setBusy(true);
    setMessage('');
    try {
      const result = await apiClient.PUT('/api/v1/notifications/settings/preference', {
        body: preference,
      });
      if (!result.data) throw new Error();
      setSettings(
        (previous) =>
          previous && {
            ...previous,
            preferences: previous.preferences.map((row) =>
              row.type === preference.type ? preference : row,
            ),
          },
      );
    } catch {
      setFailed(true);
      setMessage('Unable to save notification channels.');
    } finally {
      setBusy(false);
    }
  }

  async function saveSchedule() {
    const schedule = NotificationScheduleSchema.safeParse(settings?.schedule);
    if (!schedule.success) {
      setFailed(true);
      setMessage('Enter a time in HH:MM format and a time zone such as Europe/London.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const result = await apiClient.PUT('/api/v1/notifications/settings/schedule', {
        body: schedule.data,
      });
      const saved = result.data;
      if (!saved) throw new Error();
      setSettings((previous) => previous && { ...previous, schedule: saved });
      setFailed(false);
      setMessage('Schedule saved.');
    } catch {
      setFailed(true);
      setMessage('Unable to save the digest schedule.');
    } finally {
      setBusy(false);
    }
  }

  async function enablePush() {
    setBusy(true);
    try {
      const status = await registerPushNotifications(true);
      const messages = {
        enabled: 'Mobile push is enabled for this device.',
        denied: 'Allow notifications for Vehicles Marketplace in your device settings.',
        unavailable: 'Mobile push is unavailable in this build.',
      };
      setPushStatus(messages[status]);
    } catch {
      setPushStatus('Unable to enable mobile push.');
    } finally {
      setBusy(false);
    }
  }

  const text = rnStyle({ color: tokens.text });
  const muted = rnStyle({ color: tokens.textMuted });
  if (!settings) return <Text style={text}>{message || 'Loading settings…'}</Text>;
  const { schedule } = settings;
  const changeSchedule = (change: Partial<typeof schedule>) => {
    setMessage('');
    setSettings({ ...settings, schedule: { ...schedule, ...change } });
  };
  const input = rnStyle({
    color: tokens.text,
    borderWidth: 1,
    borderRadius: 8,
    borderColor: tokens.border,
    padding: 8,
  });
  return (
    <>
      <Card>
        <View style={{ gap: 10 }}>
          <Text
            accessibilityRole="header"
            style={rnStyle({ color: tokens.text, fontWeight: '700', fontSize: 18 })}
          >
            Digest delivery
          </Text>
          <Text style={muted}>
            Applies to watchlist adds, traffic spikes and competitor price drops.
          </Text>
          <View
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Text style={text}>Send instantly</Text>
            <Switch
              accessibilityLabel="Send digests instantly"
              disabled={busy}
              value={schedule.cadence === 'INSTANT'}
              onValueChange={(value) => changeSchedule({ cadence: value ? 'INSTANT' : 'DAILY' })}
            />
          </View>
          {schedule.cadence === 'DAILY' && (
            <>
              <Text style={text}>Daily time (HH:MM)</Text>
              <TextInput
                accessibilityLabel="Daily time in 24-hour format"
                style={input}
                value={schedule.time}
                editable={!busy}
                maxLength={5}
                onChangeText={(time) => changeSchedule({ time })}
              />
              <Text style={text}>Time zone</Text>
              <TextInput
                accessibilityLabel="Time zone"
                style={input}
                value={schedule.timeZone}
                editable={!busy}
                autoCorrect={false}
                autoCapitalize="none"
                onChangeText={(timeZone) => changeSchedule({ timeZone })}
              />
              <Button
                variant="secondary"
                disabled={busy}
                onPress={() => {
                  changeSchedule({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
                }}
              >
                Use device time zone
              </Button>
            </>
          )}
          <Button disabled={busy} onPress={() => void saveSchedule()}>
            Save schedule
          </Button>
        </View>
      </Card>
      <Text
        accessibilityRole="header"
        style={rnStyle({ color: tokens.text, fontWeight: '700', fontSize: 18 })}
      >
        Delivery channels
      </Text>
      {Platform.OS !== 'web' && (
        <Button variant="secondary" disabled={busy} onPress={() => void enablePush()}>
          Enable push on this device
        </Button>
      )}
      {!!pushStatus && (
        <Text style={text} accessibilityLiveRegion="polite">
          {pushStatus}
        </Text>
      )}
      {settings.preferences.map((preference) => (
        <Card key={preference.type}>
          <Text style={rnStyle({ color: tokens.text, fontWeight: '600' })}>
            {NOTIFICATION_LABELS[preference.type]}
          </Text>
          {channels.map(([key, label]) => (
            <View
              key={key}
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Text style={text}>{label}</Text>
              <Switch
                accessibilityLabel={`${NOTIFICATION_LABELS[preference.type]}, ${label}`}
                disabled={busy}
                value={preference[key]}
                onValueChange={(value) => void savePreference({ ...preference, [key]: value })}
              />
            </View>
          ))}
        </Card>
      ))}
      {!!message && (
        <Text
          style={text}
          accessibilityRole={failed ? 'alert' : undefined}
          accessibilityLiveRegion="polite"
        >
          {message}
        </Text>
      )}
    </>
  );
}
