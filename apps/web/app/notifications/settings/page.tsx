'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button, Card } from '@vehicles-marketplace/ui-web';
import {
  NOTIFICATION_LABELS,
  NotificationScheduleSchema,
  type NotificationPreference,
  type NotificationSettings,
} from '@vehicles-marketplace/validation';
import { apiClient } from '../../_lib/api-client';
import { useSession } from '../../_lib/auth-client';

const channels = [
  ['inAppEnabled', 'In-app'],
  ['pushEnabled', 'Mobile push'],
  ['emailEnabled', 'Email'],
] as const;

export default function NotificationSettingsPage() {
  const { data: session, isPending } = useSession();
  return (
    <main className="mx-auto max-w-4xl space-y-5 p-4 sm:p-8">
      <Link href="/notifications" className="underline">
        Notifications
      </Link>
      <h1 className="text-3xl font-semibold">Notification settings</h1>
      {isPending ? (
        <p>Loading account…</p>
      ) : session ? (
        <Settings key={session.user.id} />
      ) : (
        <p>
          <Link href="/login" className="underline">
            Log in
          </Link>{' '}
          to change your notification settings.
        </p>
      )}
    </main>
  );
}

function Settings() {
  const [settings, setSettings] = useState<NotificationSettings>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void apiClient
      .GET('/api/v1/notifications/settings', { signal: controller.signal })
      .then(({ data }) => {
        if (!data) throw new Error();
        if (!controller.signal.aborted) setSettings(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Unable to load notification settings.');
      });
    return () => controller.abort();
  }, []);

  async function savePreference(preference: NotificationPreference) {
    setBusy(true);
    setError('');
    setSaved(false);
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
      setSaved(true);
    } catch {
      setError('Unable to save notification channels.');
    } finally {
      setBusy(false);
    }
  }

  async function saveSchedule() {
    const schedule = NotificationScheduleSchema.safeParse(settings?.schedule);
    setSaved(false);
    if (!schedule.success) {
      setError(schedule.error.issues[0]?.message ?? 'Choose a time and time zone.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await apiClient.PUT('/api/v1/notifications/settings/schedule', {
        body: schedule.data,
      });
      if (!result.data) throw new Error();
      setSettings((previous) => previous && { ...previous, schedule: result.data! });
      setSaved(true);
    } catch {
      setError('Unable to save the digest schedule.');
    } finally {
      setBusy(false);
    }
  }

  if (!settings) return <p role={error ? 'alert' : 'status'}>{error || 'Loading settings…'}</p>;
  const { schedule, preferences } = settings;
  const changeSchedule = (change: Partial<typeof schedule>) => {
    setSaved(false);
    setSettings({ ...settings, schedule: { ...schedule, ...change } });
  };
  return (
    <>
      <Card className="space-y-4 p-4">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void saveSchedule();
          }}
        >
          <h2 className="text-lg font-semibold">Digest delivery</h2>
          <p className="text-sm text-textMuted">
            Applies to watchlist adds, traffic spikes and competitor price drops.
          </p>
          <div className="flex flex-wrap items-end gap-4">
            <label className="grid gap-1">
              Frequency
              <select
                className="rounded-md border border-border bg-background p-2"
                value={schedule.cadence}
                disabled={busy}
                onChange={(event) =>
                  changeSchedule({
                    cadence: event.target.value === 'INSTANT' ? 'INSTANT' : 'DAILY',
                  })
                }
              >
                <option value="DAILY">Daily</option>
                <option value="INSTANT">Instant</option>
              </select>
            </label>
            {schedule.cadence === 'DAILY' && (
              <>
                <label className="grid gap-1">
                  Local time
                  <input
                    type="time"
                    required
                    value={schedule.time}
                    disabled={busy}
                    className="rounded-md border border-border bg-background p-2"
                    onChange={(event) => changeSchedule({ time: event.target.value })}
                  />
                </label>
                <label className="grid gap-1">
                  Time zone
                  <input
                    value={schedule.timeZone}
                    required
                    list="notification-time-zones"
                    disabled={busy}
                    className="rounded-md border border-border bg-background p-2"
                    onChange={(event) => changeSchedule({ timeZone: event.target.value })}
                  />
                  <datalist id="notification-time-zones">
                    {Intl.supportedValuesOf('timeZone').map((timeZone) => (
                      <option key={timeZone} value={timeZone} />
                    ))}
                  </datalist>
                </label>
              </>
            )}
          </div>
          <Button type="submit" disabled={busy}>
            Save schedule
          </Button>
        </form>
      </Card>
      <Card className="overflow-x-auto p-4">
        <h2 className="text-lg font-semibold">Delivery channels</h2>
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="py-2 text-left">
                Alert
              </th>
              {channels.map(([key, label]) => (
                <th key={key} scope="col" className="px-2 font-medium">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preferences.map((preference) => (
              <tr key={preference.type} className="border-b border-border last:border-0">
                <th scope="row" className="py-3 pr-2 text-left font-medium">
                  {NOTIFICATION_LABELS[preference.type]}
                </th>
                {channels.map(([key, label]) => (
                  <td key={key} className="text-center">
                    <input
                      type="checkbox"
                      checked={preference[key]}
                      disabled={busy}
                      aria-label={`${NOTIFICATION_LABELS[preference.type]}, ${label}`}
                      onChange={(event) =>
                        void savePreference({ ...preference, [key]: event.target.checked })
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {error && <p role="alert">{error}</p>}
      {saved && <p role="status">Settings saved.</p>}
    </>
  );
}
