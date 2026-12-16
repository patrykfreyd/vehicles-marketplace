'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { startConversation } from '@vehicles-marketplace/api-client/messaging';
import { recommendationParams } from '@vehicles-marketplace/api-client';
import type { RecommendationContext } from '@vehicles-marketplace/validation';
import { track } from '../_lib/analytics';
import { Button } from '@vehicles-marketplace/ui-web';
import { apiClient } from '../_lib/api-client';

export function MessageSeller({
  listingId,
  recommendation,
}: {
  listingId: string;
  recommendation?: RecommendationContext;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function open(intent?: 'offer' | 'viewing') {
    setBusy(true);
    setError('');
    try {
      const conversation = await startConversation(apiClient, listingId);
      if (!intent)
        track('MESSAGE_STARTED', { listingId, properties: { conversationId: conversation.id } });
      const query = new URLSearchParams(recommendationParams(recommendation));
      if (intent) query.set('intent', intent);
      router.push(
        `/messages/${encodeURIComponent(conversation.id)}${query.size ? `?${query}` : ''}`,
      );
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to open the conversation.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void open()}>
          {busy ? 'Opening…' : 'Message seller'}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => void open('offer')}>
          Make an offer
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => void open('viewing')}>
          Request a viewing
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
