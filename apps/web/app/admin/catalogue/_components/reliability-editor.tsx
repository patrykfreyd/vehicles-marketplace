'use client';

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { z } from 'zod';
import {
  ReliabilityNoteRequestSchema,
  ReliabilityNoteSchema,
  ReliabilityReviewSchema,
  type ReliabilityNote,
  type ReliabilityReview,
} from '@vehicles-marketplace/catalogue-types';
import { Button, Card, Input, showToast } from '@vehicles-marketplace/ui-web';
import { apiClient } from '../../../_lib/api-client';

export function ReliabilityEditor({
  derivativeId,
  engineFamily,
}: {
  derivativeId: string;
  engineFamily?: string;
}) {
  const [notes, setNotes] = useState<ReliabilityNote[]>();
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void apiClient
      .GET('/api/v1/catalogue-admin/derivatives/{id}/reliability', {
        params: { path: { id: derivativeId } },
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (!controller.signal.aborted) setNotes(z.array(ReliabilityNoteSchema).parse(data));
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadError(true);
      });
    return () => controller.abort();
  }, [derivativeId]);

  async function draft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const parsed = ReliabilityNoteRequestSchema.safeParse(Object.fromEntries(new FormData(form)));
    if (!parsed.success) {
      showToast('error', 'Enter a title and note.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await apiClient.POST(
        '/api/v1/catalogue-admin/derivatives/{id}/reliability',
        {
          params: { path: { id: derivativeId } },
          body: parsed.data,
        },
      );
      const created = ReliabilityNoteSchema.parse(data);
      setNotes((list) => [created, ...(list ?? [])]);
      form.reset();
    } catch {
      showToast('error', 'Unable to save the draft.');
    } finally {
      setBusy(false);
    }
  }

  async function review(note: ReliabilityNote, input: ReliabilityReview) {
    setBusy(true);
    try {
      const { data } = await apiClient.PATCH('/api/v1/catalogue-admin/reliability/{id}', {
        params: { path: { id: note.id } },
        body: input,
      });
      const saved = ReliabilityNoteSchema.parse(data);
      setNotes((list) => list?.map((item) => (item.id === saved.id ? saved : item)));
    } catch {
      showToast('error', 'Unable to change the review status. Reload the note and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <form className="space-y-3" onSubmit={(event) => void draft(event)}>
          <h2 className="text-xl font-semibold">New reliability note</h2>
          <fieldset disabled={busy || !notes} className="space-y-3">
            <label className="block">
              <span className="block text-sm font-medium">Applies to</span>
              <select
                name="scope"
                className="h-10 rounded-md border border-borderStrong bg-background px-3"
              >
                <option value="DERIVATIVE">This derivative</option>
                {engineFamily && <option value="ENGINE">{engineFamily} engine family</option>}
              </select>
            </label>
            <label className="block">
              <span className="text-sm font-medium">Title</span>
              <Input name="title" required maxLength={160} />
            </label>
            <label className="block">
              <span className="block text-sm font-medium">Note</span>
              <textarea
                name="body"
                required
                maxLength={5000}
                rows={4}
                className="w-full rounded-md border border-borderStrong bg-background p-3"
              />
            </label>
            <Button type="submit">Save draft</Button>
          </fieldset>
        </form>
      </Card>
      {loadError && <p role="alert">Unable to load reliability notes. Reload to try again.</p>}
      {notes?.map((note) => (
        <Card key={note.id} className="space-y-3">
          <h3 className="font-semibold">{note.title}</h3>
          <p className="whitespace-pre-line">{note.body}</p>
          <p className="text-sm text-textMuted">
            {note.scope === 'ENGINE' ? 'Engine family' : 'Derivative'} ·{' '}
            {note.status.replaceAll('_', ' ')}
            {note.source && ` · ${note.source.name}`}
          </p>
          {note.status === 'REVIEW_REQUIRED' && (
            <form
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                const source = new FormData(event.currentTarget);
                const parsed = ReliabilityReviewSchema.safeParse({
                  action: 'confirm',
                  sourceName: source.get('sourceName'),
                  sourceUrl: source.get('sourceUrl') || undefined,
                });
                if (parsed.success) void review(note, parsed.data);
                else showToast('error', 'Enter a source name and an optional HTTP or HTTPS URL.');
              }}
            >
              <fieldset disabled={busy} className="space-y-2">
                <label className="block">
                  <span className="text-sm font-medium">Source name</span>
                  <Input name="sourceName" maxLength={160} required />
                </label>
                <label className="block">
                  <span className="text-sm font-medium">Source URL (optional)</span>
                  <Input type="url" name="sourceUrl" maxLength={1000} />
                </label>
                <Button type="submit">Confirm source and publish</Button>
              </fieldset>
            </form>
          )}
          <div className="flex flex-wrap gap-2">
            {note.status === 'AI_DRAFT' && (
              <Button disabled={busy} onClick={() => void review(note, { action: 'review' })}>
                Send to review
              </Button>
            )}
            {note.status === 'SOURCE_CONFIRMED' && (
              <Button disabled={busy} onClick={() => void review(note, { action: 'approve' })}>
                Approve
              </Button>
            )}
            {note.status !== 'DEPRECATED' && (
              <Button
                disabled={busy}
                variant="secondary"
                onClick={() => void review(note, { action: 'reject' })}
              >
                Reject
              </Button>
            )}
          </div>
        </Card>
      ))}
    </div>
  );
}
