'use client';

import { useEffect, useState } from 'react';
import { Button, Card, ConfirmDialog, showToast } from '@vehicles-marketplace/ui-web';
import {
  ApiErrorSchema,
  FraudFlagTypeSchema,
  ModerationHistorySchema,
  ModerationQueueSchema,
  ReportReasonSchema,
  REPORT_REASON_LABELS,
  type ModerationDecision,
  type ModerationQueueQuery,
  type ModerationAppealSchema,
} from '@vehicles-marketplace/validation';
import type { z } from 'zod';
import { apiClient } from '../../_lib/api-client';

type Queue = z.infer<typeof ModerationQueueSchema>;
type Row = Queue['items'][number];
type History = z.infer<typeof ModerationHistorySchema>;
type Appeal = z.infer<typeof ModerationAppealSchema>;
const actionLabels = {
  DISMISS: 'Dismiss',
  WARN: 'Warn',
  SUSPEND_LISTING: 'Suspend listing',
  HIDE_REVIEW: 'Hide review',
  BAN_USER: 'Ban user',
};
const selectClass = 'h-10 rounded-md border border-border bg-surface px-3 text-sm';
const label = (value: string) =>
  value
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (c) => c.toUpperCase());
function reasonLabel(reason: Row['reason']) {
  const parsed = ReportReasonSchema.safeParse(reason);
  return parsed.success ? REPORT_REASON_LABELS[parsed.data] : label(reason);
}

function HistoryPanel({ row }: { row: Row }) {
  const [history, setHistory] = useState<History>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    apiClient
      .GET('/api/v1/admin/moderation/history/{entityType}/{entityId}', {
        params: { path: { entityType: row.entityType, entityId: row.entityId } },
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (data) setHistory(data);
        else setError(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [row.entityType, row.entityId]);
  if (error) return <p role="alert">Unable to load prior history. Close and reopen to retry.</p>;
  if (!history) return <p role="status">Loading prior history...</p>;
  return (
    <div className="mt-3 space-y-4 border-t border-border pt-3 text-sm">
      <div>
        <h3 className="font-semibold">Reports and fraud flags ({history.items.length})</h3>
        <ul className="mt-2 space-y-2">
          {history.items.map((item) => (
            <li key={item.source + item.id}>
              <p>
                {reasonLabel(item.reason)} / {label(item.source)} / {label(item.status)} /{' '}
                {new Date(item.createdAt).toLocaleString('en-GB')}
              </p>
              {item.reporterId && <p className="text-textMuted">Reporter {item.reporterId}</p>}
              {item.details && (
                <p className="whitespace-pre-wrap break-words text-textMuted">{item.details}</p>
              )}
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="font-semibold">Moderation actions ({history.actions.length})</h3>
        {history.actions.length === 0 && <p>No previous actions.</p>}
        <ul className="mt-2 space-y-2">
          {history.actions.map((action) => (
            <li key={action.id}>
              <p>
                {actionLabels[action.action]} / {new Date(action.createdAt).toLocaleString('en-GB')}
              </p>
              <p className="text-textMuted">
                Moderator {action.moderatorId} / {action.entityType} {action.entityId}
              </p>
              {action.reason && <p className="whitespace-pre-wrap">{action.reason}</p>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function QueueItem({ row, onDecided }: { row: Row; onDecided: () => void }) {
  const [reason, setReason] = useState('');
  const [history, setHistory] = useState(false);
  const [confirm, setConfirm] = useState<ModerationDecision['action']>();
  const [busy, setBusy] = useState(false);
  async function decide(action: ModerationDecision['action']) {
    setBusy(true);
    try {
      const result = await apiClient.POST('/api/v1/admin/moderation/{source}/{id}/decision', {
        params: { path: { source: row.source, id: row.id } },
        body: { action, reason },
      });
      if (!result.data)
        throw new Error(
          ApiErrorSchema.safeParse(result.error).data?.message || 'Unable to record decision.',
        );
      showToast('success', 'Moderation decision recorded.');
      onDecided();
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Unable to record decision.');
    } finally {
      setBusy(false);
      setConfirm(undefined);
    }
  }
  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-semibold">
          {label(row.source)} / {label(row.entityType)} / {reasonLabel(row.reason)}
        </span>
        <span className="rounded border border-border px-2 py-1">
          {label(row.severity)} severity
        </span>
        <time className="text-textMuted">{new Date(row.createdAt).toLocaleString('en-GB')}</time>
      </div>
      <div className="rounded-lg border border-border bg-surface p-4">
        <h2 className="font-semibold">{row.content?.title || 'Content unavailable'}</h2>
        <p className="text-sm text-textMuted">
          {row.entityId} {row.content?.listingStatus && '/ ' + label(row.content.listingStatus)}
        </p>
        {row.content && (
          <>
            <p className="text-sm text-textMuted">
              User {row.content.userName || row.content.userId}
              {row.content.banned ? ' (banned)' : ''}
            </p>
            <p className="mt-2 whitespace-pre-wrap break-words">{row.content.text}</p>
          </>
        )}
      </div>
      {row.reporterId && <p className="text-sm text-textMuted">Reporter {row.reporterId}</p>}
      {row.details && <p className="whitespace-pre-wrap break-words text-sm">{row.details}</p>}
      <Button variant="secondary" onClick={() => setHistory(!history)} aria-expanded={history}>
        {history ? 'Hide' : 'Show'} prior history
      </Button>
      {history && <HistoryPanel row={row} />}
      <label className="block text-sm">
        Decision reason (optional)
        <textarea
          className="mt-1 block w-full rounded-md border border-border bg-surface p-2"
          rows={2}
          maxLength={4000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => void decide('DISMISS')}>
          Dismiss
        </Button>
        <Button
          variant="secondary"
          disabled={busy || !row.content}
          onClick={() => void decide('WARN')}
        >
          Warn
        </Button>
        {row.entityType === 'LISTING' && (
          <Button
            variant="destructive"
            disabled={busy || !row.content || row.content.listingStatus === 'SUSPENDED'}
            onClick={() => setConfirm('SUSPEND_LISTING')}
          >
            Suspend listing
          </Button>
        )}
        {row.entityType === 'REVIEW' && (
          <Button
            variant="destructive"
            disabled={busy || !row.content}
            onClick={() => setConfirm('HIDE_REVIEW')}
          >
            Hide review
          </Button>
        )}
        <Button
          variant="destructive"
          disabled={busy || !row.content || row.content.banned}
          onClick={() => setConfirm('BAN_USER')}
        >
          Ban user
        </Button>
      </div>
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirm(undefined);
        }}
        title={confirm ? actionLabels[confirm] + '?' : 'Confirm action'}
        description={
          confirm === 'BAN_USER'
            ? 'The user will lose access immediately and all active sessions will be revoked.'
            : confirm === 'HIDE_REVIEW'
              ? 'The review will be removed from the public profile and rating.'
              : 'This advert will disappear from public surfaces and the seller will see it as suspended.'
        }
        confirmLabel={confirm ? actionLabels[confirm] : 'Confirm'}
        loading={busy}
        onConfirm={() => {
          if (confirm) void decide(confirm);
        }}
      />
    </Card>
  );
}

function Appeals() {
  const [items, setItems] = useState<Appeal[]>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    apiClient
      .GET('/api/v1/admin/moderation/appeals', { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (data) setItems(data);
        else setError(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [attempt]);
  async function review(id: string) {
    setBusy(id);
    try {
      const { data } = await apiClient.POST('/api/v1/admin/moderation/appeals/{id}/review', {
        params: { path: { id } },
      });
      if (!data) throw new Error();
      showToast('success', 'Appeal marked reviewed.');
      setAttempt((value) => value + 1);
    } catch {
      showToast('error', 'Unable to mark appeal reviewed.');
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Support requests</h2>
      <p className="text-sm text-textMuted">
        Review the request and contact the requester using their email address.
      </p>
      {error ? (
        <p role="alert">
          Unable to load support requests.{' '}
          <Button
            onClick={() => {
              setError(false);
              setAttempt(attempt + 1);
            }}
          >
            Retry
          </Button>
        </p>
      ) : !items ? (
        <p>Loading requests...</p>
      ) : !items.length ? (
        <p>No open support requests.</p>
      ) : (
        items.map((item) => (
          <Card key={item.id} className="space-y-2 p-4">
            <p className="font-semibold">{item.email}</p>
            <p className="text-sm text-textMuted">
              {item.id} / {new Date(item.createdAt).toLocaleString('en-GB')}
            </p>
            <p className="whitespace-pre-wrap break-words">{item.details}</p>
            <div className="flex items-center gap-3">
              <a
                className="underline"
                href={`mailto:${encodeURIComponent(item.email)}?subject=${encodeURIComponent('Moderation support ' + item.id)}`}
              >
                Email requester
              </a>
              <Button
                variant="secondary"
                disabled={!!busy}
                loading={busy === item.id}
                onClick={() => void review(item.id)}
              >
                Mark reviewed
              </Button>
            </div>
          </Card>
        ))
      )}
    </section>
  );
}

export default function ModerationPage() {
  const [query, setQuery] = useState<ModerationQueueQuery>({ page: 1 });
  const [queue, setQueue] = useState<Queue>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    apiClient
      .GET('/api/v1/admin/moderation', { params: { query }, signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (data) setQueue(data);
        else setError(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [query, attempt]);
  function filter(value: Partial<ModerationQueueQuery>) {
    setQueue(undefined);
    setError(false);
    setQuery({ ...query, ...value, page: 1 });
  }
  function refresh() {
    setQueue(undefined);
    setError(false);
    setAttempt((value) => value + 1);
  }
  function page(value: number) {
    setQueue(undefined);
    setQuery({ ...query, page: value });
  }
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Moderation queue</h1>
      <div className="flex flex-wrap gap-3">
        <label className="grid gap-1 text-sm">
          Source
          <select
            className={selectClass}
            value={query.source || ''}
            onChange={(e) =>
              filter({ source: (e.target.value || undefined) as ModerationQueueQuery['source'] })
            }
          >
            <option value="">All sources</option>
            <option value="REPORT">User reports</option>
            <option value="FRAUD_FLAG">Fraud flags</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Entity type
          <select
            className={selectClass}
            value={query.entityType || ''}
            onChange={(e) =>
              filter({
                entityType: (e.target.value || undefined) as ModerationQueueQuery['entityType'],
              })
            }
          >
            <option value="">All entities</option>
            <option value="LISTING">Listings</option>
            <option value="USER">Users</option>
            <option value="MESSAGE">Messages</option>
            <option value="REVIEW">Dealer reviews</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Reason
          <select
            className={selectClass}
            value={query.reason || ''}
            onChange={(e) =>
              filter({ reason: (e.target.value || undefined) as ModerationQueueQuery['reason'] })
            }
          >
            <option value="">All reasons</option>
            {[...ReportReasonSchema.options, ...FraudFlagTypeSchema.options].map((value) => (
              <option key={value} value={value}>
                {reasonLabel(value)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Severity
          <select
            className={selectClass}
            value={query.severity || ''}
            onChange={(e) =>
              filter({
                severity: (e.target.value || undefined) as ModerationQueueQuery['severity'],
              })
            }
          >
            <option value="">All severities</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
        </label>
      </div>
      {error ? (
        <p role="alert">
          Unable to load queue. <Button onClick={refresh}>Retry</Button>
        </p>
      ) : !queue ? (
        <p role="status">Loading moderation queue...</p>
      ) : (
        <>
          <p className="text-sm text-textMuted">{queue.total} open items</p>
          {!queue.items.length && <p>No items awaiting review.</p>}
          {queue.items.map((row) => (
            <QueueItem key={row.source + row.id} row={row} onDecided={refresh} />
          ))}
          <div className="flex items-center gap-3">
            <Button
              variant="secondary"
              disabled={query.page <= 1}
              onClick={() => page(query.page - 1)}
            >
              Previous
            </Button>
            <span>
              Page {query.page} of {queue.totalPages}
            </span>
            <Button
              variant="secondary"
              disabled={query.page >= queue.totalPages}
              onClick={() => page(query.page + 1)}
            >
              Next
            </Button>
          </div>
        </>
      )}
      <Appeals />
    </div>
  );
}
