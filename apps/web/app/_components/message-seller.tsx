'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { startConversation } from '@vehicles-marketplace/api-client/messaging';
import { Button } from '@vehicles-marketplace/ui-web';
import { apiClient } from '../_lib/api-client';

export function MessageSeller({ listingId }: { listingId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div>
      <Button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError('');
          try {
            const conversation = await startConversation(apiClient, listingId);
            router.push(`/messages/${encodeURIComponent(conversation.id)}`);
          } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Unable to message the seller.');
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Opening…' : 'Message seller'}
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
