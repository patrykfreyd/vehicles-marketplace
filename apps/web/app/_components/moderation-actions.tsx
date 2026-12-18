'use client';

import { useState } from 'react';
import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  showToast,
} from '@vehicles-marketplace/ui-web';
import {
  ApiErrorSchema,
  REPORT_REASON_LABELS,
  ReportRequestSchema,
  type ReportRequest,
} from '@vehicles-marketplace/validation';
import { apiClient } from '../_lib/api-client';

export function ReportButton({
  entityType,
  entityId,
  label,
}: Pick<ReportRequest, 'entityType' | 'entityId'> & { label: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const parsed = ReportRequestSchema.safeParse({ entityType, entityId, reason, details });
    if (!parsed.success) {
      setInvalid(true);
      return;
    }
    setBusy(true);
    try {
      const result = await apiClient.POST('/api/v1/reports', { body: parsed.data });
      if (!result.data)
        throw new Error(
          ApiErrorSchema.safeParse(result.error).data?.message || 'Unable to submit your report.',
        );
      showToast('success', 'Report submitted for review.');
      setOpen(false);
      setReason('');
      setDetails('');
      setInvalid(false);
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Unable to submit your report.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
      >
        <DialogContent>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>Tell our moderation team what happened.</DialogDescription>
          <form
            className="mt-4 space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <label className="block text-sm font-medium">
              Reason
              <select
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setInvalid(false);
                }}
                aria-invalid={invalid}
                className="mt-1 block w-full rounded-md border border-border bg-surface p-2"
              >
                <option value="">Select a reason</option>
                {Object.entries(REPORT_REASON_LABELS).map(([value, text]) => (
                  <option key={value} value={value}>
                    {text}
                  </option>
                ))}
              </select>
            </label>
            {invalid && (
              <p role="alert" className="text-sm text-error">
                Select a report reason.
              </p>
            )}
            <label className="block text-sm font-medium">
              Additional details (optional)
              <textarea
                value={details}
                onChange={(event) => setDetails(event.target.value)}
                maxLength={4000}
                rows={4}
                className="mt-1 block w-full rounded-md border border-border bg-surface p-2"
              />
            </label>
            <Button type="submit" loading={busy}>
              Submit report
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function BlockUserButton({ userId, onBlocked }: { userId: string; onBlocked?: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  async function block() {
    setBusy(true);
    try {
      const result = await apiClient.POST('/api/v1/users/{id}/block', {
        params: { path: { id: userId } },
      });
      if (!result.data)
        throw new Error(
          ApiErrorSchema.safeParse(result.error).data?.message || 'Unable to block user.',
        );
      setBlocked(true);
      setOpen(false);
      showToast('success', 'User blocked.');
      onBlocked?.();
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : 'Unable to block user.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button variant="ghost" size="sm" disabled={blocked} onClick={() => setOpen(true)}>
        {blocked ? 'User blocked' : 'Block user'}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Block this user?"
        description="Neither of you will be able to send messages, and their cars will be hidden from your search and feed."
        confirmLabel="Block user"
        loading={busy}
        onConfirm={() => void block()}
      />
    </>
  );
}
