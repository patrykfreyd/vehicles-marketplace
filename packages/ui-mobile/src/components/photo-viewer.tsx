import { useEffect, useRef, useState } from 'react';
import { Image, Text, View } from 'react-native';
import type { Media } from '@vehicles-marketplace/validation';
import { galleryPhotos, photoIndex, photoUrl, type PhotoGroup } from '@vehicles-marketplace/utils';
import { Button } from './button';
import { rnStyle } from '../lib/rn-style';
import { useTheme } from '../theme/theme-provider';

export function PhotoViewer({ media }: { media: Media[] }) {
  const { tokens } = useTheme();
  const [group, setGroup] = useState<PhotoGroup>('EXTERIOR');
  const [positions, setPositions] = useState({ EXTERIOR: 0, INTERIOR: 0, OTHER: 0 });
  const start = useRef<number | null>(null);
  const photos = galleryPhotos(media, group);
  const index = photoIndex(positions[group], photos.length);
  const photo = photos[index];
  const move = (delta: number) =>
    setPositions((p) => ({ ...p, [group]: photoIndex(index + delta, photos.length) }));
  useEffect(() => {
    for (const adjacent of [photos[index - 1], photos[index + 1]])
      if (adjacent) void Image.prefetch(photoUrl(adjacent, 'medium')).catch(() => {});
  }, [photos, index]);
  return (
    <View style={rnStyle({ gap: 12 })}>
      <View style={rnStyle({ flexDirection: 'row', gap: 6 })}>
        {(['EXTERIOR', 'INTERIOR', 'OTHER'] as const).map((g) => (
          <Button
            key={g}
            variant={g === group ? 'primary' : 'secondary'}
            accessibilityState={{ selected: g === group }}
            onPress={() => setGroup(g)}
          >
            {g === 'EXTERIOR' ? 'Exterior' : g === 'INTERIOR' ? 'Interior' : 'Other photos'}
          </Button>
        ))}
      </View>
      <View
        testID="photo-swipe"
        onTouchStart={(e) => {
          start.current = e.nativeEvent.pageX;
        }}
        onTouchEnd={(e) => {
          if (start.current !== null && Math.abs(start.current - e.nativeEvent.pageX) > 40)
            move(start.current > e.nativeEvent.pageX ? 1 : -1);
          start.current = null;
        }}
      >
        {photo ? (
          <Image
            source={{ uri: photoUrl(photo, 'medium') }}
            accessibilityLabel={`${group.toLowerCase()} photo ${index + 1}`}
            resizeMode="contain"
            style={rnStyle({ width: '100%', aspectRatio: 4 / 3, borderRadius: 12 })}
          />
        ) : (
          <Text style={rnStyle({ color: tokens.text, padding: 30 })}>
            No {group.toLowerCase()} photos available.
          </Text>
        )}
      </View>
      <View
        style={rnStyle({
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        })}
      >
        <Button accessibilityLabel="Previous photo" disabled={index === 0} onPress={() => move(-1)}>
          Previous
        </Button>
        <Text accessibilityLiveRegion="polite" style={rnStyle({ color: tokens.text })}>
          {group === 'EXTERIOR' ? 'Exterior' : group === 'INTERIOR' ? 'Interior' : 'Other'}{' '}
          {photos.length ? index + 1 : 0}/{photos.length}
        </Text>
        <Button
          accessibilityLabel="Next photo"
          disabled={!photos.length || index >= photos.length - 1}
          onPress={() => move(1)}
        >
          Next
        </Button>
      </View>
    </View>
  );
}
