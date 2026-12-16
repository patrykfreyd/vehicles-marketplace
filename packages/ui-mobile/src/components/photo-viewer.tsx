import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import type { Media } from '@vehicles-marketplace/validation';
import {
  coverPhotoGroup,
  galleryPhotos,
  photoIndex,
  type PhotoGroup,
} from '@vehicles-marketplace/utils';
import { Button } from './button';
import { rnStyle } from '../lib/rn-style';
import { useTheme } from '../theme/theme-provider';

// Mobile browsing only downloads processed medium/thumbnail variants.
export const mobilePhotoUrl = (photo: Media) => photo.mediumUrl ?? photo.thumbnailUrl;

export function PhotoViewer({
  media,
  onPhotoView,
  height,
  onZoomChange,
}: {
  media: Media[];
  onPhotoView?: (group: PhotoGroup, position: number) => void;
  height?: number;
  onZoomChange?: (zooming: boolean) => void;
}) {
  const { tokens } = useTheme();
  const [chosenGroup, setGroup] = useState<PhotoGroup>();
  const group = chosenGroup ?? coverPhotoGroup(media);
  const [positions, setPositions] = useState({ EXTERIOR: 0, INTERIOR: 0, OTHER: 0 });
  const scale = useSharedValue(1);
  const hadPinch = useSharedValue(false);
  const photos = galleryPhotos(media, group).filter((p) => mobilePhotoUrl(p));
  const index = photoIndex(positions[group], photos.length);
  const photo = photos[index];
  const viewed = useRef<string | undefined>(undefined);
  const photoId = photo?.id;
  useEffect(() => {
    if (!onPhotoView || viewed.current === photoId) return;
    viewed.current = photoId;
    if (photoId) onPhotoView(group, index + 1);
  }, [group, index, onPhotoView, photoId]);
  const move = (delta: number) => {
    scale.set(1);
    setPositions((p) => ({ ...p, [group]: photoIndex(index + delta, photos.length) }));
  };
  const pan = Gesture.Pan()
    .activeOffsetX([-20, 20])
    .failOffsetY([-16, 16])
    .maxPointers(1)
    .runOnJS(true)
    .onBegin(() => {
      hadPinch.set(false);
    })
    .onEnd((event) => {
      if (!hadPinch.get() && Math.abs(event.translationX) > 40)
        move(event.translationX < 0 ? 1 : -1);
    });
  const pinch = Gesture.Pinch()
    .onStart(() => {
      hadPinch.set(true);
      if (onZoomChange) runOnJS(onZoomChange)(true);
    })
    .onUpdate((event) => {
      scale.set(Math.min(4, Math.max(1, event.scale)));
    })
    .onFinalize(() => {
      scale.set(withTiming(1));
      if (onZoomChange) runOnJS(onZoomChange)(false);
    });
  const zoomStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const urls = [photos[index - 1], photo, photos[index + 1]]
    .flatMap((p) => (p && mobilePhotoUrl(p) ? [mobilePhotoUrl(p)!] : []))
    .join('|');
  useEffect(() => {
    if (urls) void Image.prefetch(urls.split('|'), { cachePolicy: 'disk' }).catch(() => {});
  }, [urls]);
  useEffect(() => () => onZoomChange?.(false), [onZoomChange]);
  return (
    <View style={rnStyle({ gap: 12, height })}>
      <View style={rnStyle({ flexDirection: 'row', gap: 6 })}>
        {(['EXTERIOR', 'INTERIOR', 'OTHER'] as const).map((g) => (
          <Button
            key={g}
            variant={g === group ? 'primary' : 'secondary'}
            accessibilityState={{ selected: g === group }}
            onPress={() => {
              scale.set(1);
              setGroup(g);
            }}
          >
            {g === 'EXTERIOR' ? 'Exterior' : g === 'INTERIOR' ? 'Interior' : 'Other photos'}
          </Button>
        ))}
      </View>
      <GestureDetector gesture={Gesture.Simultaneous(pinch, pan)}>
        <Animated.View
          testID="photo-swipe"
          style={[rnStyle({ overflow: 'hidden', flex: height ? 1 : undefined }), zoomStyle]}
        >
          {photo ? (
            <Image
              source={{ uri: mobilePhotoUrl(photo)! }}
              accessibilityLabel={`${group.toLowerCase()} photo ${index + 1}`}
              contentFit="contain"
              cachePolicy="disk"
              recyclingKey={photo.id}
              style={rnStyle({
                width: '100%',
                height: height ? '100%' : undefined,
                aspectRatio: height ? undefined : 4 / 3,
                borderRadius: 12,
              })}
            />
          ) : (
            <Text style={rnStyle({ color: tokens.text, padding: 30 })}>
              No {group.toLowerCase()} photos available.
            </Text>
          )}
        </Animated.View>
      </GestureDetector>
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
