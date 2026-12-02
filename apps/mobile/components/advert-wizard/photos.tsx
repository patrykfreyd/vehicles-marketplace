import { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { View } from 'react-native';
import { Button, ConfirmDialog, Select, rnStyle } from '@vehicles-marketplace/ui-mobile';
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
import { apiClient } from '../../lib/api-client';
import { Actions, Alert, Copy, Panel, type StepProps } from './shared';

function photoForm(asset: ImagePicker.ImagePickerAsset) {
  const body = new FormData();
  if (asset.file) {
    body.append('file', asset.file);
    return body;
  }
  const extension = (asset.fileName ?? asset.uri).split('.').pop()?.toLowerCase();
  const type =
    asset.mimeType ??
    (extension === 'heic' || extension === 'heif' || extension === 'png'
      ? `image/${extension}`
      : 'image/jpeg');
  const name = asset.fileName ?? `advert-photo.${type.split('/')[1]}`;
  // React Native FormData accepts a URI part instead of a browser File.
  body.append('file', { uri: asset.uri, type, name } as unknown as Blob);
  return body;
}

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
  const [target, setTarget] = useState<Media>();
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
    <>
      <Button
        disabled={action.busy || rows.length >= 30}
        onPress={() =>
          void act(async () => {
            const result = await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              allowsMultipleSelection: true,
              selectionLimit: 30 - rows.length,
            });
            if (result.canceled) return;
            if (result.assets.length + rows.length > 30)
              throw new Error('An advert can have up to 30 photos.');
            for (const asset of result.assets) await uploadPhoto(apiClient, id, photoForm(asset));
          })
        }
      >
        Add photos
      </Button>
      <Copy kind="muted">JPG, PNG and HEIC/HEIF. Up to 20 MB per photo.</Copy>
      {photos.error ? (
        <>
          <Alert>{photos.error}</Alert>
          <Button variant="secondary" onPress={photos.reload}>
            Retry
          </Button>
        </>
      ) : !photos.data ? (
        <Copy>Loading photos…</Copy>
      ) : null}
      {coverage && (
        <Panel>
          <Copy kind="heading">Photo coverage</Copy>
          {MediaCategorySchema.options
            .filter((category) => MEDIA_COVERAGE_RECOMMENDED_MINIMUMS[category])
            .map((category) => (
              <Copy key={category}>
                {category[0]}
                {category.slice(1).toLowerCase()} {coverage.counts[category]} of{' '}
                {MEDIA_COVERAGE_RECOMMENDED_MINIMUMS[category]}
              </Copy>
            ))}
        </Panel>
      )}
      {rows.some(
        (photo) => photo.status === 'DONE' && photo.category === 'EXTERIOR' && photo.thumbnailUrl,
      ) && (
        <Button
          variant="secondary"
          disabled={action.busy}
          onPress={() => void act(() => suggestCoverPhoto(apiClient, id))}
        >
          Suggest cover photo
        </Button>
      )}
      {rows.map((photo, index) => (
        <Panel key={photo.id}>
          <Image
            source={{ uri: photo.thumbnailUrl ?? photo.originalUrl }}
            accessibilityLabel={`Advert photo ${index + 1}`}
            style={rnStyle({ width: '100%', aspectRatio: 16 / 9, borderRadius: 8 })}
            contentFit="cover"
          />
          <Copy kind="muted">
            {photo.status === 'DONE'
              ? photo.isCoverPhoto
                ? 'Cover photo'
                : 'Ready'
              : photo.status === 'FAILED'
                ? 'Processing failed'
                : 'Processing…'}
          </Copy>
          {!action.busy && (
            <Select
              value={photo.category ?? undefined}
              label={`Category for photo ${index + 1}`}
              placeholder="Uncategorised"
              options={MediaCategorySchema.options.map((category) => ({
                value: category,
                label: category.toLowerCase(),
              }))}
              onValueChange={(value) => {
                const parsed = MediaCategorySchema.safeParse(value);
                if (parsed.success)
                  void act(() => changePhotoCategory(apiClient, photo.id, parsed.data));
              }}
            />
          )}
          <View style={rnStyle({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 })}>
            {photo.status === 'DONE' && !photo.isCoverPhoto && (
              <Button
                variant="secondary"
                disabled={action.busy}
                onPress={() => void act(() => setCoverPhoto(apiClient, photo.id))}
              >
                Set as cover
              </Button>
            )}
            <Button
              variant="secondary"
              disabled={action.busy || index === 0}
              onPress={() =>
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
              disabled={action.busy || index === rows.length - 1}
              onPress={() =>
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
                disabled={action.busy}
                onPress={() => void act(() => retryPhoto(apiClient, photo.id))}
              >
                Retry
              </Button>
            )}
            <Button variant="secondary" disabled={action.busy} onPress={() => setTarget(photo)}>
              Remove
            </Button>
          </View>
        </Panel>
      ))}
      {navigation && !ready && (
        <Copy kind="muted">At least one photo must finish processing before you can continue.</Copy>
      )}
      <Alert>{action.error}</Alert>
      {navigation && (
        <Actions
          busy={action.busy}
          valid={ready}
          next={() => void action.run(navigation.proceed)}
          save={() => void action.run(navigation.exit)}
        />
      )}
      <ConfirmDialog
        open={Boolean(target)}
        onOpenChange={(open) => {
          if (!open) setTarget(undefined);
        }}
        title="Remove this photo?"
        confirmLabel="Remove photo"
        description={action.error || 'The photo will be removed from your advert.'}
        loading={action.busy}
        onConfirm={() => {
          if (target)
            void act(async () => {
              await removePhoto(apiClient, target.id);
              setTarget(undefined);
            });
        }}
      />
    </>
  );
}
