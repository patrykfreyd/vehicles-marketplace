'use client';
import { useEffect, useRef, useState } from 'react';
import type { Media } from '@vehicles-marketplace/validation';
import {
  coverPhotoGroup,
  galleryPhotos,
  photoIndex,
  photoUrl,
  type PhotoGroup,
} from '@vehicles-marketplace/utils';
import { Button } from './button';

export function PhotoViewer({
  media,
  onPhotoView,
  label = 'Vehicle photos',
}: {
  media: Media[];
  onPhotoView?: (group: PhotoGroup, position: number) => void;
  label?: string;
}) {
  const [chosenGroup, setGroup] = useState<PhotoGroup>();
  const group = chosenGroup ?? coverPhotoGroup(media);
  const [positions, setPositions] = useState({ EXTERIOR: 0, INTERIOR: 0, OTHER: 0 });
  const start = useRef<number | null>(null);
  const photos = galleryPhotos(media, group);
  const index = photoIndex(positions[group], photos.length);
  const photo = photos[index];
  const viewed = useRef<string | undefined>(undefined);
  const photoId = photo?.id;
  useEffect(() => {
    if (!onPhotoView || viewed.current === photoId) return;
    viewed.current = photoId;
    if (photoId) onPhotoView(group, index + 1);
  }, [group, index, onPhotoView, photoId]);
  const move = (delta: number) =>
    setPositions((p) => ({ ...p, [group]: photoIndex(index + delta, photos.length) }));
  useEffect(() => {
    for (const adjacent of [photos[index - 1], photos[index + 1]]) {
      if (adjacent) {
        const image = new Image();
        image.src = photoUrl(adjacent, 'large');
      }
    }
  }, [photos, index]);
  return (
    <section
      aria-label={label}
      tabIndex={0}
      className="space-y-3 rounded-xl border p-3 focus-visible:outline-2"
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          move(e.key === 'ArrowRight' ? 1 : -1);
        }
      }}
    >
      <div className="flex gap-2">
        {(['EXTERIOR', 'INTERIOR', 'OTHER'] as const).map((g) => (
          <Button
            key={g}
            variant={g === group ? 'primary' : 'secondary'}
            aria-pressed={g === group}
            onClick={() => setGroup(g)}
          >
            {g === 'OTHER' ? 'Other photos' : g === 'EXTERIOR' ? 'Exterior' : 'Interior'} (
            {galleryPhotos(media, g).length})
          </Button>
        ))}
      </div>
      <div
        className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg bg-muted"
        onTouchStart={(e) => {
          start.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          const x = e.changedTouches[0]?.clientX;
          if (start.current !== null && x !== undefined && Math.abs(start.current - x) > 40)
            move(start.current > x ? 1 : -1);
          start.current = null;
        }}
      >
        {photo ? (
          <img
            src={photoUrl(photo, 'large')}
            srcSet={
              photo.mediumUrl && photo.largeUrl
                ? `${photo.mediumUrl} 900w, ${photo.largeUrl} 1600w`
                : undefined
            }
            sizes="(min-width: 1024px) 65vw, 100vw"
            alt={`${group.toLowerCase()} photo ${index + 1}`}
            className="h-full w-full object-contain"
          />
        ) : (
          <p>No {group.toLowerCase()} photos available.</p>
        )}
      </div>
      <div className="flex items-center justify-between">
        <Button
          variant="secondary"
          aria-label="Previous photo"
          disabled={index === 0}
          onClick={() => move(-1)}
        >
          Previous
        </Button>
        <span aria-live="polite">
          {group === 'EXTERIOR' ? 'Exterior' : group === 'INTERIOR' ? 'Interior' : 'Other'}{' '}
          {photos.length ? index + 1 : 0}/{photos.length}
        </span>
        <Button
          variant="secondary"
          aria-label="Next photo"
          disabled={!photos.length || index >= photos.length - 1}
          onClick={() => move(1)}
        >
          Next
        </Button>
      </div>
    </section>
  );
}
