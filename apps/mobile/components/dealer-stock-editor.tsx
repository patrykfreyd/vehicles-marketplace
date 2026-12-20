import { useCallback, useState } from 'react';
import { Button, ConfirmDialog, Input } from '@vehicles-marketplace/ui-mobile';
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
import { apiClient } from '../lib/api-client';
import { Alert, Copy, Panel } from './advert-wizard/shared';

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
    <Panel>
      <Copy kind="heading">Edit advert</Copy>
      <Input
        accessibilityLabel="Advert title"
        value={title}
        onChangeText={setTitle}
        placeholder="Advert title"
      />
      <Input
        accessibilityLabel="Description"
        multiline
        value={description}
        onChangeText={setDescription}
        placeholder="Description"
      />
      <Input
        accessibilityLabel="Asking price in pounds"
        keyboardType="decimal-pad"
        value={price}
        onChangeText={setPrice}
      />
      <Button
        loading={action.busy}
        onPress={() =>
          void action.run(async () => {
            await updateDealerAdvert(apiClient, listing.id, { title, description, price });
            await finish();
          })
        }
      >
        Save advert
      </Button>
      {dealerStockTransitions[listing.status]?.map((target) => (
        <Button
          key={target}
          variant="secondary"
          disabled={action.busy}
          onPress={() => setStatus(target)}
        >
          {stockStatusLabels[target] || target}
        </Button>
      ))}
      <Button variant="secondary" disabled={action.busy} onPress={close}>
        Close
      </Button>
      <Alert>{action.error}</Alert>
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
    </Panel>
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
  if (listing.error) return <Alert>{listing.error}</Alert>;
  if (!listing.data) return <Copy>Loading advert...</Copy>;
  return <StockForm listing={listing.data} close={close} onSaved={onSaved} />;
}
