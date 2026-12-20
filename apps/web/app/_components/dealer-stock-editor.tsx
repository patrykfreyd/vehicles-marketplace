'use client';

import { useCallback, useState } from 'react';
import { Button, ConfirmDialog, Input } from '@vehicles-marketplace/ui-web';
import {
  changeDealerAdvertStatus,
  dealerStockTransitions,
  loadDealerAdvert,
  stockStatusLabels,
  updateDealerAdvert,
  useWizardAction,
  useWizardResource,
} from '@vehicles-marketplace/advert-wizard';
import type { Listing, ListingStatus } from '@vehicles-marketplace/validation';
import { apiClient } from '../_lib/api-client';

function StockForm({
  listing,
  close,
  onSaved,
}: {
  listing: Listing;
  close: () => void;
  onSaved: () => Promise<void>;
}) {
  const [title, setTitle] = useState(listing.title ?? '');
  const [description, setDescription] = useState(listing.description ?? '');
  const [price, setPrice] = useState((listing.pricePence / 100).toFixed(2));
  const [status, setStatus] = useState<ListingStatus>();
  const action = useWizardAction();
  const finish = async () => {
    await onSaved();
    close();
  };
  return (
    <div className="w-full rounded-lg border border-border p-4 space-y-4">
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(async () => {
            await updateDealerAdvert(apiClient, listing.id, { title, description, price });
            await finish();
          });
        }}
      >
        <label className="grid gap-1">
          Advert title
          <Input value={title} onChange={(event) => setTitle(event.target.value)} required />
        </label>
        <label className="grid gap-1">
          Description
          <textarea
            rows={4}
            className="rounded-md border border-border bg-surface p-2"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            required
          />
        </label>
        <label className="grid gap-1">
          Asking price (GBP)
          <Input
            inputMode="decimal"
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            required
          />
        </label>
        <Button type="submit" loading={action.busy}>
          Save advert
        </Button>
      </form>
      <div className="flex flex-wrap gap-2">
        {dealerStockTransitions[listing.status]?.map((target) => (
          <Button
            key={target}
            variant="secondary"
            disabled={action.busy}
            onClick={() => setStatus(target)}
          >
            {stockStatusLabels[target]}
          </Button>
        ))}
        <Button variant="ghost" disabled={action.busy} onClick={close}>
          Close
        </Button>
      </div>
      {action.error && (
        <p role="alert" className="text-error">
          {action.error}
        </p>
      )}
      <ConfirmDialog
        open={!!status}
        onOpenChange={(open) => {
          if (!open && !action.busy) setStatus(undefined);
        }}
        title={((status && stockStatusLabels[status]) || 'Change status') + '?'}
        description="This changes the availability of the advert for buyers."
        confirmLabel="Confirm"
        loading={action.busy}
        onConfirm={() => {
          if (status)
            void action.run(async () => {
              await changeDealerAdvertStatus(apiClient, listing.id, status);
              await finish();
            });
        }}
      />
    </div>
  );
}

export function DealerStockEditor({
  id,
  close,
  onSaved,
}: {
  id: string;
  close: () => void;
  onSaved: () => Promise<void>;
}) {
  const listing = useWizardResource(useCallback(() => loadDealerAdvert(apiClient, id), [id]));
  if (listing.error)
    return (
      <div role="alert">
        {listing.error}{' '}
        <Button variant="secondary" onClick={close}>
          Close
        </Button>
      </div>
    );
  if (!listing.data) return <p role="status">Loading advert...</p>;
  return <StockForm listing={listing.data} close={close} onSaved={onSaved} />;
}
