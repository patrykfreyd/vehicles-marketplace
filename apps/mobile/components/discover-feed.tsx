import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { FlashList, type FlashListRef, type ViewToken } from '@shopify/flash-list';
import { Image } from 'expo-image';
import * as Location from 'expo-location';
import { Link, Stack, useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Bookmark, Heart } from 'lucide-react-native';
import { Button, PhotoViewer, rnStyle, showToast, useTheme } from '@vehicles-marketplace/ui-mobile';
import { money, priceAssessmentLabels } from '@vehicles-marketplace/utils';
import {
  recommendationParams,
  trackDetailPhoto,
  trackRecommendation,
} from '@vehicles-marketplace/api-client';
import {
  ApiErrorSchema,
  DiscoverResponseSchema,
  SavedStateSchema,
  SavedStatesResponseSchema,
  type DiscoverTab,
  type SavedState,
} from '@vehicles-marketplace/validation';
import { apiClient } from '../lib/api-client';
import { track } from '../lib/analytics';
import { listingDimensions } from '@vehicles-marketplace/analytics-types';
import { useSession } from '../lib/auth-client';
import { useListingImpressions } from '../lib/listing-impressions';
import {
  appendFeed,
  mutateSavedState,
  preloadUrls,
  signalDiscover,
  type FeedEntry,
} from '../lib/discover';

const tabs = [
  ['FOR_YOU', 'For You'],
  ['NEARBY', 'Nearby'],
  ['LATEST', 'Latest'],
  ['PRICE_DROPS', 'Price Drops'],
  ['FOLLOWING', 'Following'],
] as const;
export function DiscoverFeed() {
  const { data: session } = useSession();
  const { tokens } = useTheme();
  const [tab, setTab] = useState<DiscoverTab | 'FOLLOWING'>('FOR_YOU');
  const [origin, setOrigin] = useState<{ originLatitude: number; originLongitude: number }>();
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState(
    'Allow location access to find cars near you.',
  );
  const [revision, setRevision] = useState(0);
  const insets = useSafeAreaInsets();
  async function locate() {
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setLocationMessage(
          'Location permission is off. Enable it in device settings, then try again.',
        );
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setOrigin({
        originLatitude: position.coords.latitude,
        originLongitude: position.coords.longitude,
      });
    } catch {
      setLocationMessage('We could not find your location. Please try again.');
    } finally {
      setLocating(false);
    }
  }
  return (
    <View
      style={rnStyle({ flex: 1, backgroundColor: tokens.background, paddingBottom: insets.bottom })}
    >
      <Stack.Screen
        options={{
          title: 'Discover',
          headerRight: () => (
            <Button variant="ghost" onPress={() => setRevision((v) => v + 1)}>
              Refresh
            </Button>
          ),
        }}
      />
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={rnStyle({ padding: 8, gap: 6 })}
        >
          {tabs.map(([value, label]) => (
            <Button
              key={value}
              variant={tab === value ? 'primary' : 'secondary'}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === value }}
              onPress={() => setTab(value)}
            >
              {label}
            </Button>
          ))}
        </ScrollView>
      </View>
      {tab === 'FOLLOWING' ? (
        <View style={rnStyle({ padding: 24, gap: 12 })}>
          <Text style={rnStyle({ color: tokens.text })}>
            Following is coming later. You’ll be able to follow dealers, makes and models in a
            future update.
          </Text>
          <Button onPress={() => setTab('FOR_YOU')}>Browse For You</Button>
        </View>
      ) : tab === 'NEARBY' && !origin ? (
        <View style={rnStyle({ padding: 24, gap: 12 })}>
          <Text style={rnStyle({ color: tokens.text })}>{locationMessage}</Text>
          <Button disabled={locating} onPress={() => void locate()}>
            {locating ? 'Finding your location…' : 'Use my location'}
          </Button>
        </View>
      ) : (
        <Feed
          key={`${tab}:${session?.user.id ?? 'guest'}:${revision}:${JSON.stringify(origin)}`}
          tab={tab}
          origin={origin}
          userId={session?.user.id}
        />
      )}
    </View>
  );
}

function Feed({
  tab,
  origin,
  userId,
}: {
  tab: DiscoverTab;
  origin?: { originLatitude: number; originLongitude: number };
  userId?: string;
}) {
  const { tokens } = useTheme();
  const impressions = useListingImpressions('feed');
  const [entries, setEntries] = useState<FeedEntry[]>([]);
  const entriesRef = useRef(entries);
  const [height, setHeight] = useState(0);
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  const [zooming, setZooming] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string>();
  const [ended, setEnded] = useState(false);
  const [emptyPage, setEmptyPage] = useState(false);
  const list = useRef<FlashListRef<FeedEntry>>(null);
  const cursor = useRef<string | null | undefined>(undefined);
  const loading = useRef(false);
  const saveLocks = useRef(new Set<string>());
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(new Set());
  const beginSave = useCallback((id: string) => {
    if (saveLocks.current.has(id)) return false;
    saveLocks.current.add(id);
    setSavingIds(new Set(saveLocks.current));
    return true;
  }, []);
  const endSave = useCallback((id: string) => {
    saveLocks.current.delete(id);
    setSavingIds(new Set(saveLocks.current));
  }, []);
  const alive = useRef(true);
  const controller = useRef<AbortController | null>(null);
  const [sessionId] = useState(
    () => `discover-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  const seen = useRef<string | undefined>(undefined);
  const seenRecommendations = useRef(new Set<string>());
  const heightRef = useRef(height);
  useEffect(() => {
    heightRef.current = height;
  }, [height]);
  const load = useCallback(async () => {
    if (loading.current || cursor.current === null) return;
    loading.current = true;
    setBusy(true);
    setError(undefined);
    const abort = new AbortController();
    controller.current = abort;
    const timeout = setTimeout(() => abort.abort(), 30000);
    try {
      const result = await apiClient.GET('/api/v1/discover/feed', {
        params: { query: { tab, ...origin, cursor: cursor.current ?? undefined } },
        signal: abort.signal,
      });
      if (!result.response.ok)
        throw new Error(
          ApiErrorSchema.safeParse(result.error).data?.message ??
            'Could not load cars. Please try again.',
        );
      const data = DiscoverResponseSchema.parse(result.data);
      let states: Record<string, SavedState> = {};
      if (userId && data.items.length) {
        const saved = await apiClient.POST('/api/v1/discover/saved-state', {
          body: { listingIds: data.items.map((i) => i.listingId) },
          signal: abort.signal,
        });
        if (!saved.response.ok)
          throw new Error('Could not load your saved cars. Please try again.');
        states = SavedStatesResponseSchema.parse(saved.data).states;
      }
      if (!alive.current || controller.current !== abort) return;
      const merged = appendFeed(entriesRef.current, data, states);
      setEmptyPage(merged.entries.length + merged.removed === entriesRef.current.length);
      entriesRef.current = merged.entries;
      setEntries(merged.entries);
      if (merged.removed) {
        const preservedIndex = Math.max(0, indexRef.current - merged.removed);
        indexRef.current = preservedIndex;
        setIndex(preservedIndex);
        // Keep the same car visible when evicting old pages; native offset adjustment is disabled.
        requestAnimationFrame(() =>
          list.current?.scrollToOffset({
            offset: preservedIndex * heightRef.current,
            animated: false,
          }),
        );
      }
      cursor.current = data.nextCursor;
      setEnded(data.nextCursor === null);
    } catch (cause) {
      if (alive.current && controller.current === abort)
        setError(cause instanceof Error ? cause.message : 'Could not load cars. Please try again.');
    } finally {
      clearTimeout(timeout);
      if (controller.current === abort) {
        loading.current = false;
        if (alive.current) setBusy(false);
      }
    }
  }, [tab, origin, userId]);
  useEffect(() => {
    alive.current = true;
    signalDiscover({ type: 'DISCOVER_SESSION_STARTED', tab, sessionId });
    track('DISCOVER_SESSION_STARTED', { properties: { tab, discoverSessionId: sessionId } });
    void load();
    return () => {
      track('DISCOVER_SESSION_ENDED', { properties: { tab, discoverSessionId: sessionId } });
      alive.current = false;
      controller.current?.abort();
      loading.current = false;
    };
  }, [load, sessionId, tab]);
  useEffect(() => {
    // A snapshot page may disappear when its listings are paused; continue to the next page.
    if (!busy && !error && !ended && (entries.length === 0 || emptyPage)) void load();
  }, [busy, error, ended, entries.length, emptyPage, load]);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (userId && entriesRef.current.length) {
        const ids = entriesRef.current
          .slice(Math.max(0, indexRef.current - 1), indexRef.current + 2)
          .map((e) => e.item.listingId);
        void apiClient
          .POST('/api/v1/discover/saved-state', { body: { listingIds: ids } })
          .then((result) => {
            if (!active || !result.response.ok) return;
            const states = SavedStatesResponseSchema.parse(result.data).states;
            entriesRef.current = entriesRef.current.map((e) =>
              states[e.item.listingId] && !saveLocks.current.has(e.item.listingId)
                ? { ...e, saved: states[e.item.listingId] }
                : e,
            );
            setEntries(entriesRef.current);
          })
          .catch(() => {});
      }
      return () => {
        active = false;
      };
    }, [userId]),
  );
  useEffect(() => {
    const urls = preloadUrls(entries, index);
    if (urls.length) void Image.prefetch(urls, { cachePolicy: 'disk' }).catch(() => {});
    const item = entries[index]?.item;
    const id = item?.listingId;
    if (item && id && id !== seen.current) {
      if (seen.current) {
        signalDiscover({ type: 'CAR_SKIPPED', listingId: seen.current, sessionId });
        track('CAR_SKIPPED', {
          listingId: seen.current,
          properties: { discoverSessionId: sessionId },
        });
      }
      signalDiscover({ type: 'CAR_IMPRESSION', listingId: id, sessionId });
      track('CAR_IMPRESSION', {
        ...listingDimensions(item),
        properties: { discoverSessionId: sessionId, position: index + 1 },
      });
      seen.current = id;
    }
  }, [entries, index, sessionId]);
  const onViewable = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken<FeedEntry>[] }) => {
      const visible = viewableItems.find((item) => item.isViewable);
      if (visible) {
        const { item, recommendation } = visible.item;
        impressions.add(item.listingId);
        if (recommendation && !seenRecommendations.current.has(recommendation.recommendationId)) {
          seenRecommendations.current.add(recommendation.recommendationId);
          trackRecommendation(
            track,
            'RECOMMENDATION_IMPRESSION',
            recommendation,
            listingDimensions(item),
          );
        }
      }
      const next = visible?.index;
      if (next !== null && next !== undefined) {
        indexRef.current = next;
        setIndex(next);
      }
    },
    [impressions],
  );
  const updateSaved = useCallback((id: string, saved: SavedState) => {
    entriesRef.current = entriesRef.current.map((e) =>
      e.item.listingId === id ? { ...e, saved } : e,
    );
    setEntries(entriesRef.current);
  }, []);
  return (
    <View style={{ flex: 1 }} onLayout={(e) => setHeight(Math.round(e.nativeEvent.layout.height))}>
      {height > 0 && (
        <FlashList
          ref={list}
          data={entries}
          keyExtractor={(e) => e.item.listingId}
          extraData={{ index, height }}
          drawDistance={height}
          maxItemsInRecyclePool={3}
          snapToInterval={height}
          decelerationRate="fast"
          disableIntervalMomentum
          scrollEnabled={!zooming}
          maintainVisibleContentPosition={{ disabled: true }}
          showsVerticalScrollIndicator={false}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          onEndReached={() => {
            if (!error) void load();
          }}
          onEndReachedThreshold={2}
          renderItem={({ item, index: cardIndex }) => (
            <View style={rnStyle({ height, padding: 8 })}>
              {Math.abs(cardIndex - index) <= 1 && (
                <DiscoverCard
                  key={item.item.listingId}
                  entry={item}
                  active={cardIndex === index}
                  height={height - 16}
                  userId={userId}
                  onSaved={updateSaved}
                  onZoomChange={setZooming}
                  pending={savingIds.has(item.item.listingId)}
                  beginSave={beginSave}
                  endSave={endSave}
                />
              )}
            </View>
          )}
          ListEmptyComponent={
            <View style={rnStyle({ padding: 24, gap: 12 })}>
              {busy ? (
                <ActivityIndicator accessibilityLabel="Loading cars" />
              ) : (
                <Text style={rnStyle({ color: tokens.text })}>
                  {error ??
                    (tab === 'PRICE_DROPS'
                      ? 'No price drops in the last 14 days. Check back soon.'
                      : 'No cars to show yet. Check back soon.')}
                </Text>
              )}
            </View>
          }
          ListFooterComponent={
            entries.length ? (
              <View style={rnStyle({ padding: 16, gap: 8 })}>
                {busy && <ActivityIndicator accessibilityLabel="Loading more cars" />}
                {ended && (
                  <Text style={rnStyle({ color: tokens.text })}>
                    You’re all caught up. Refresh to discover more cars.
                  </Text>
                )}
              </View>
            ) : null
          }
        />
      )}
      {error && (
        <View style={rnStyle({ padding: 12, backgroundColor: tokens.background })}>
          <Text accessibilityRole="alert" style={rnStyle({ color: tokens.text })}>
            {error}
          </Text>
          <Button onPress={() => void load()}>Try again</Button>
        </View>
      )}
    </View>
  );
}

function DiscoverCard({
  entry,
  active,
  height,
  userId,
  onSaved,
  onZoomChange,
  pending,
  beginSave,
  endSave,
}: {
  entry: FeedEntry;
  active: boolean;
  height: number;
  userId?: string;
  onSaved: (id: string, state: SavedState) => void;
  onZoomChange: (zooming: boolean) => void;
  pending: boolean;
  beginSave: (id: string) => boolean;
  endSave: (id: string) => void;
}) {
  const { item, card, recommendation } = entry;
  const saved = entry.saved ?? { liked: false, watched: false };
  const router = useRouter();
  const scale = useSharedValue(1);
  const heartStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  async function toggle(kind: 'like' | 'watch') {
    if (!userId) {
      showToast('info', 'Log in to like or watch cars.');
      router.push('/login');
      return;
    }
    if (!beginSave(item.listingId)) return;
    if (kind === 'like' && !saved.liked)
      scale.set(withSequence(withTiming(1.3, { duration: 120 }), withTiming(1)));
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 15000);
    try {
      const path = kind === 'like' ? '/api/v1/listings/{id}/like' : '/api/v1/listings/{id}/watch';
      const options = { params: { path: { id: item.listingId } }, signal: abort.signal };
      await mutateSavedState(
        saved,
        kind,
        async (enabled) => {
          const response = enabled
            ? await apiClient.POST(path, options)
            : await apiClient.DELETE(path, options);
          if (!response.response.ok)
            throw new Error(
              ApiErrorSchema.safeParse(response.error).data?.message ??
                'Could not save this car. Please try again.',
            );
          const updated = SavedStateSchema.parse(response.data);
          if (enabled && (kind === 'like' ? updated.liked : updated.watched)) {
            track(kind === 'like' ? 'LIKE' : 'WATCHLIST_ADD', listingDimensions(item));
            trackRecommendation(
              track,
              kind === 'like' ? 'RECOMMENDATION_LIKE' : 'RECOMMENDATION_WATCH',
              recommendation,
              listingDimensions(item),
            );
          }
          return updated;
        },
        (state) => onSaved(item.listingId, state),
      );
    } catch (cause) {
      showToast('error', cause instanceof Error ? cause.message : 'Could not save this car.');
    } finally {
      clearTimeout(timeout);
      endSave(item.listingId);
    }
  }
  return (
    <View style={{ flex: 1 }}>
      <PhotoViewer
        media={card.media}
        height={height}
        onZoomChange={onZoomChange}
        onPhotoView={
          active
            ? (group, position) => trackDetailPhoto(track, listingDimensions(item), group, position)
            : undefined
        }
      />
      <View
        style={rnStyle({
          position: 'absolute',
          left: 8,
          right: 8,
          bottom: 58,
          padding: 12,
          borderRadius: 12,
          backgroundColor: 'rgba(0,0,0,0.82)',
          gap: 4,
        })}
      >
        <Text style={rnStyle({ color: '#fff', fontSize: 26, fontWeight: '700' })}>
          {money(item.pricePence)}
        </Text>
        {card.priceAssessment && card.priceAssessment.assessment !== 'INSUFFICIENT_DATA' && (
          <Text style={rnStyle({ color: '#fff', fontSize: 12 })}>
            {priceAssessmentLabels[card.priceAssessment.assessment]}
          </Text>
        )}
        <Link
          href={{
            pathname: '/listings/[id]',
            params: { id: item.listingId, ...recommendationParams(recommendation) },
          }}
          onPress={() => {
            track('DETAIL_OPENED', {
              ...listingDimensions(item),
              properties: { surface: 'discover', distanceMiles: item.distanceMiles },
            });
            trackRecommendation(
              track,
              'RECOMMENDATION_CLICK',
              recommendation,
              listingDimensions(item),
            );
          }}
          accessibilityLabel={`View ${item.makeName} ${item.modelName}`}
          style={rnStyle({ color: '#fff', fontSize: 18, fontWeight: '600' })}
        >
          {item.makeName} {item.modelName} · {item.derivativeName}
        </Link>
        <Text style={rnStyle({ color: '#fff' })}>
          {item.firstRegisteredAt?.slice(0, 4) ?? 'Year not recorded'} ·{' '}
          {item.mileageMiles.toLocaleString('en-GB')} miles ·{' '}
          {item.distanceMiles === null
            ? (item.locationPostcodeArea ?? 'Location unavailable')
            : `${Math.round(item.distanceMiles)} miles away`}
        </Text>
        <Text style={rnStyle({ color: '#fff' })}>
          {card.sellerType === 'DEALER' ? 'Trade seller' : 'Private seller'}
          {item.status === 'RESERVED' ? ' · Reserved' : ''}
        </Text>
        <Text style={rnStyle({ color: '#fff', fontSize: 12 })}>
          Finance estimates are coming in a future update.
        </Text>
        <View style={rnStyle({ flexDirection: 'row', gap: 20, marginTop: 6 })}>
          <Animated.View style={heartStyle}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={saved.liked ? 'Unlike car' : 'Like car'}
              accessibilityState={{ selected: saved.liked, disabled: pending }}
              disabled={pending}
              onPress={() => void toggle('like')}
              style={rnStyle({
                minWidth: 48,
                minHeight: 44,
                alignItems: 'center',
                justifyContent: 'center',
              })}
            >
              <Heart
                color={saved.liked ? '#ff6780' : '#fff'}
                fill={saved.liked ? '#ff6780' : 'transparent'}
              />
            </Pressable>
          </Animated.View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={saved.watched ? 'Stop watching car' : 'Watch car'}
            accessibilityState={{ selected: saved.watched, disabled: pending }}
            disabled={pending}
            onPress={() => void toggle('watch')}
            style={rnStyle({
              minWidth: 48,
              minHeight: 44,
              alignItems: 'center',
              justifyContent: 'center',
            })}
          >
            <Bookmark color="#fff" fill={saved.watched ? '#fff' : 'transparent'} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}
