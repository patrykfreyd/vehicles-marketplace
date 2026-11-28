'use client';

import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Input,
  showToast,
} from '@vehicles-marketplace/ui-web';
import {
  ApiErrorSchema,
  CollectionSchema,
  CollectionsResponseSchema,
  type Collection,
} from '@vehicles-marketplace/validation';
import { apiClient } from '../_lib/api-client';

export function CollectionPicker({ listingId }: { listingId: string }) {
  const [open, setOpen] = useState(false);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    const result = await apiClient.GET('/api/v1/collections');
    setLoading(false);
    if (!result.response.ok)
      return showToast(
        'error',
        ApiErrorSchema.safeParse(result.error).data?.message ?? 'Could not load collections.',
      );
    setCollections(CollectionsResponseSchema.parse(result.data).items);
  }

  async function add(collectionId: string) {
    const result = await apiClient.POST('/api/v1/collections/{id}/items/{listingId}', {
      params: { path: { id: collectionId, listingId } },
    });
    if (!result.response.ok)
      return showToast(
        'error',
        ApiErrorSchema.safeParse(result.error).data?.message ?? 'Could not add this car.',
      );
    showToast('success', 'Car added to collection.');
    setOpen(false);
  }

  async function create() {
    if (!name.trim()) return;
    const result = await apiClient.POST('/api/v1/collections', { body: { name } });
    if (!result.response.ok)
      return showToast(
        'error',
        ApiErrorSchema.safeParse(result.error).data?.message ?? 'Could not create collection.',
      );
    const collection = CollectionSchema.parse(result.data);
    setName('');
    await add(collection.id);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void load();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary">Add to collection</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Add to collection</DialogTitle>
        <DialogDescription>Choose an existing collection or create a new one.</DialogDescription>
        <div className="mt-4 space-y-2">
          {loading ? (
            <p role="status">Loading collections…</p>
          ) : (
            collections.map((collection) => (
              <Button
                key={collection.id}
                className="w-full"
                variant="secondary"
                onClick={() => void add(collection.id)}
              >
                {collection.name} ({collection.itemCount})
              </Button>
            ))
          )}
          <div className="flex gap-2 pt-3">
            <Input
              aria-label="New collection name"
              placeholder="Create new"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Button disabled={!name.trim()} onClick={() => void create()}>
              Create & add
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
