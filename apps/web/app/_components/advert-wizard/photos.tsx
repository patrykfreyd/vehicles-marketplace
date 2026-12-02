'use client';

import Image from 'next/image';
import { Button, ConfirmDialog } from '@vehicles-marketplace/ui-web';
import {
  MEDIA_COVERAGE_RECOMMENDED_MINIMUMS,
  MediaCategorySchema,
  type Media,
} from '@vehicles-marketplace/validation';
import {
  changePhotoCategory,
  movePhoto,
  removePhoto,
  retryPhoto,
  setCoverPhoto,
  suggestCoverPhoto,
  uploadPhoto,
  useDraftPhotos,
  useWizardAction,
} from '@vehicles-marketplace/advert-wizard';
import { useEffect, useState } from 'react';
import { apiClient } from '../../_lib/api-client';
import { Alert, type StepProps } from './shared';

export function PhotosForm({
  draft: {
    listing: { id },
  },
  proceed,
  exit,
}: StepProps) {
  return <ListingPhotos id={id} navigation={{ proceed, exit }} />;
}

export function ListingPhotos({
  id,
  navigation,
  onPhotosChanged,
}: {
  id: string;
  navigation?: Pick<StepProps, 'proceed' | 'exit'>;
  onPhotosChanged?: () => void;
}) {
  const photos = useDraftPhotos(apiClient, id);
  useEffect(() => {
    if (photos.data) onPhotosChanged?.();
  }, [photos.data, onPhotosChanged]);
  const action = useWizardAction();
  const [deleteTarget, setDeleteTarget] = useState<Media>();
  const rows = photos.data?.media ?? [];
  const coverage = photos.data?.coverage;
  const ready = rows.some((photo) => photo.status === 'DONE');
  const act = (task: () => Promise<void>) =>
    action.run(async () => {
      try {
        await task();
      } finally {
        photos.reload();
      }
    });

  return (
    <section className="space-y-5">
      <div className="space-y-2">
        <label htmlFor="advert-photos" className="block font-semibold">
          Add photos
        </label>
        <input
          id="advert-photos"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/heic,image/heif,.heic,.heif"
          disabled={action.busy || rows.length >= 30}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            if (!files.length) return;
            void act(async () => {
              if (files.length + rows.length > 30)
                throw new Error('An advert can have up to 30 photos.');
              for (const file of files) {
                const body = new FormData();
                body.set('file', file);
                await uploadPhoto(apiClient, id, body);
              }
            });
          }}
        />
        <p className="text-sm text-textMuted">JPG, PNG and HEIC/HEIF. Up to 20 MB per photo.</p>
      </div>
      {photos.error ? (
        <>
          <Alert>{photos.error}</Alert>
          <Button variant="secondary" onClick={photos.reload}>
            Retry
          </Button>
        </>
      ) : !photos.data ? (
        <p role="status">Loading photos…</p>
      ) : null}
      {coverage && (
        <aside className="rounded-lg bg-surface p-4">
          <h2 className="mb-2 font-semibold">Photo coverage</h2>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {MediaCategorySchema.options
              .filter((category) => MEDIA_COVERAGE_RECOMMENDED_MINIMUMS[category])
              .map((category) => (
                <li key={category} className="capitalize">
                  {category.toLowerCase()} {coverage.counts[category]} of{' '}
                  {MEDIA_COVERAGE_RECOMMENDED_MINIMUMS[category]}
                </li>
              ))}
          </ul>
        </aside>
      )}
      {rows.some(
        (photo) => photo.status === 'DONE' && photo.category === 'EXTERIOR' && photo.thumbnailUrl,
      ) && (
        <Button
          variant="secondary"
          disabled={action.busy}
          onClick={() => void act(() => suggestCoverPhoto(apiClient, id))}
        >
          Suggest cover photo
        </Button>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((photo, index) => (
          <li className="space-y-2 rounded-lg border border-border p-3" key={photo.id}>
            <Image
              alt={`Advert photo ${index + 1}`}
              src={photo.thumbnailUrl ?? photo.originalUrl}
              width={240}
              height={160}
              unoptimized
              className="aspect-video w-full rounded-md object-cover"
            />
            <p className="text-sm text-textMuted" role="status">
              {photo.status === 'DONE'
                ? photo.isCoverPhoto
                  ? 'Cover photo'
                  : 'Ready'
                : photo.status === 'FAILED'
                  ? 'Processing failed'
                  : 'Processing…'}
            </p>
            <label className="block text-sm">
              Category
              <select
                aria-label={`Category for photo ${index + 1}`}
                className="ml-2 rounded border border-border bg-background p-1 capitalize"
                value={photo.category ?? ''}
                disabled={action.busy}
                onChange={(event) => {
                  const parsed = MediaCategorySchema.safeParse(event.target.value);
                  if (parsed.success)
                    void act(() => changePhotoCategory(apiClient, photo.id, parsed.data));
                }}
              >
                <option value="" disabled>
                  Uncategorised
                </option>
                {MediaCategorySchema.options.map((category) => (
                  <option key={category} value={category}>
                    {category.toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-1">
              {photo.status === 'DONE' && !photo.isCoverPhoto && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={action.busy}
                  onClick={() => void act(() => setCoverPhoto(apiClient, photo.id))}
                >
                  Set as cover
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                disabled={action.busy || index === 0}
                onClick={() =>
                  void act(() =>
                    movePhoto(
                      apiClient,
                      id,
                      rows.map((row) => row.id),
                      index,
                      -1,
                    ),
                  )
                }
              >
                Move earlier
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={action.busy || index === rows.length - 1}
                onClick={() =>
                  void act(() =>
                    movePhoto(
                      apiClient,
                      id,
                      rows.map((row) => row.id),
                      index,
                      1,
                    ),
                  )
                }
              >
                Move later
              </Button>
              {photo.status === 'FAILED' && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={action.busy}
                  onClick={() => void act(() => retryPhoto(apiClient, photo.id))}
                >
                  Retry
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                disabled={action.busy}
                onClick={() => setDeleteTarget(photo)}
              >
                Remove
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {navigation && !ready && (
        <p className="text-sm text-textMuted">
          At least one photo must finish processing before you can continue.
        </p>
      )}
      <Alert>{action.error}</Alert>
      {navigation && (
        <div className="flex flex-wrap gap-3">
          <Button
            disabled={action.busy || !ready}
            onClick={() => void action.run(navigation.proceed)}
          >
            Continue
          </Button>
          <Button
            disabled={action.busy}
            variant="secondary"
            onClick={() => void action.run(navigation.exit)}
          >
            Save draft
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(undefined);
        }}
        title="Remove this photo?"
        confirmLabel="Remove photo"
        loading={action.busy}
        onConfirm={() => {
          if (deleteTarget)
            void act(async () => {
              await removePhoto(apiClient, deleteTarget.id);
              setDeleteTarget(undefined);
            });
        }}
        description={action.error || 'The photo will be removed from your advert.'}
      />
    </section>
  );
}
