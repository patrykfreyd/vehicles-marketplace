import { useCallback, useState } from 'react';
import { Image } from 'expo-image';
import { Link, Stack, useFocusEffect } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import {
  Button,
  EmptyState,
  Input,
  rnStyle,
  showToast,
  useTheme,
} from '@vehicles-marketplace/ui-mobile';
import { money, searchFilterSummary } from '@vehicles-marketplace/utils';
import {
  ApiErrorSchema,
  CollectionsResponseSchema,
  RecentlyViewedResponseSchema,
  SavedListingPageSchema,
  SavedSearchRunResponseSchema,
  SavedSearchesResponseSchema,
  type Collection,
  type SavedSearch,
  type SearchResult,
} from '@vehicles-marketplace/validation';
import { apiClient } from '../lib/api-client';
import { useSession } from '../lib/auth-client';

type Tab = 'watchlist' | 'likes' | 'collections' | 'searches' | 'recent';
interface Data {
  watchlist: SearchResult[];
  likes: SearchResult[];
  collections: Collection[];
  searches: SavedSearch[];
  recent: SearchResult[];
}
const initial: Data = { watchlist: [], likes: [], collections: [], searches: [], recent: [] };
const apiMessage = (value: unknown, fallback: string) =>
  ApiErrorSchema.safeParse(value).data?.message ?? fallback;

export default function SavedScreen() {
  const { data: session } = useSession();
  const { tokens } = useTheme();
  if (!session)
    return (
      <View style={rnStyle({ flex: 1, padding: 24, backgroundColor: tokens.background })}>
        <Stack.Screen options={{ title: 'My Garage' }} />
        <EmptyState
          title="Log in to see your saved cars"
          description="Your garage syncs across devices."
          action={<Link href="/login">Log in</Link>}
        />
      </View>
    );
  return <Garage key={session.user.id} />;
}

function Garage() {
  const { tokens } = useTheme();
  const [tab, setTab] = useState<Tab>('watchlist');
  const [data, setData] = useState<Data>(initial);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [collectionName, setCollectionName] = useState('');
  const [collectionRenames, setCollectionRenames] = useState<Record<string, string>>({});
  const [runResults, setRunResults] = useState<SearchResult[]>();

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [watchlist, likes, collections, searches, recent] = await Promise.all([
        apiClient.GET('/api/v1/saved/watchlist', { params: { query: { page: 1, pageSize: 100 } } }),
        apiClient.GET('/api/v1/saved/likes', { params: { query: { page: 1, pageSize: 100 } } }),
        apiClient.GET('/api/v1/collections'),
        apiClient.GET('/api/v1/saved-searches'),
        apiClient.GET('/api/v1/saved/recently-viewed'),
      ]);
      const failed = [watchlist, likes, collections, searches, recent].find(
        (result) => !result.response.ok,
      );
      if (failed) throw new Error(apiMessage(failed.error, 'Could not load your saved items.'));
      setData({
        watchlist: SavedListingPageSchema.parse(watchlist.data).items,
        likes: SavedListingPageSchema.parse(likes.data).items,
        collections: CollectionsResponseSchema.parse(collections.data).items,
        searches: SavedSearchesResponseSchema.parse(searches.data).items,
        recent: RecentlyViewedResponseSchema.parse(recent.data).items,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load your saved items.');
    } finally {
      setLoading(false);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function removeSave(kind: 'watchlist' | 'likes', listing: SearchResult) {
    setData((current) => ({
      ...current,
      [kind]: current[kind].filter((item) => item.listingId !== listing.listingId),
    }));
    const path = kind === 'likes' ? '/api/v1/listings/{id}/like' : '/api/v1/listings/{id}/watch';
    const result = await apiClient.DELETE(path, { params: { path: { id: listing.listingId } } });
    if (!result.response.ok) {
      setData((current) => ({ ...current, [kind]: [listing, ...current[kind]] }));
      showToast('error', apiMessage(result.error, 'Could not update this car.'));
    }
  }
  async function createCollection() {
    if (!collectionName.trim()) return;
    const result = await apiClient.POST('/api/v1/collections', { body: { name: collectionName } });
    if (!result.response.ok)
      return showToast('error', apiMessage(result.error, 'Could not create collection.'));
    setCollectionName('');
    await load();
  }
  async function deleteCollection(id: string) {
    const result = await apiClient.DELETE('/api/v1/collections/{id}', { params: { path: { id } } });
    if (!result.response.ok)
      return showToast('error', apiMessage(result.error, 'Could not delete collection.'));
    setData((current) => ({
      ...current,
      collections: current.collections.filter((item) => item.id !== id),
    }));
  }
  async function renameCollection(collection: Collection) {
    const name = (collectionRenames[collection.id] ?? collection.name).trim();
    if (!name) return;
    const result = await apiClient.PATCH('/api/v1/collections/{id}', {
      params: { path: { id: collection.id } },
      body: { name },
    });
    if (!result.response.ok)
      return showToast('error', apiMessage(result.error, 'Could not rename collection.'));
    await load();
  }
  async function removeCollectionItem(collectionId: string, listingId: string) {
    const result = await apiClient.DELETE('/api/v1/collections/{id}/items/{listingId}', {
      params: { path: { id: collectionId, listingId } },
    });
    if (!result.response.ok)
      return showToast('error', apiMessage(result.error, 'Could not remove this car.'));
    setData((current) => ({
      ...current,
      collections: current.collections.map((collection) =>
        collection.id === collectionId
          ? {
              ...collection,
              itemCount: collection.itemCount - 1,
              items: collection.items.filter((item) => item.listingId !== listingId),
            }
          : collection,
      ),
    }));
  }
  async function toggle(search: SavedSearch) {
    const result = await apiClient.PATCH('/api/v1/saved-searches/{id}', {
      params: { path: { id: search.id } },
      body: { notificationsEnabled: !search.notificationsEnabled },
    });
    if (!result.response.ok)
      return showToast('error', apiMessage(result.error, 'Could not update alerts.'));
    setData((current) => ({
      ...current,
      searches: current.searches.map((item) =>
        item.id === search.id
          ? { ...item, notificationsEnabled: !item.notificationsEnabled }
          : item,
      ),
    }));
  }
  async function removeSearch(id: string) {
    const result = await apiClient.DELETE('/api/v1/saved-searches/{id}', {
      params: { path: { id } },
    });
    if (!result.response.ok)
      return showToast('error', apiMessage(result.error, 'Could not delete saved search.'));
    setData((current) => ({
      ...current,
      searches: current.searches.filter((item) => item.id !== id),
    }));
  }
  async function run(id: string) {
    const result = await apiClient.GET('/api/v1/saved-searches/{id}/run', {
      params: { path: { id } },
    });
    if (!result.response.ok)
      return showToast('error', apiMessage(result.error, 'Could not run search.'));
    setRunResults(SavedSearchRunResponseSchema.parse(result.data).items);
  }
  const listings =
    tab === 'watchlist'
      ? data.watchlist
      : tab === 'likes'
        ? data.likes
        : tab === 'recent'
          ? data.recent
          : undefined;
  return (
    <ScrollView
      style={rnStyle({ backgroundColor: tokens.background })}
      contentContainerStyle={rnStyle({ padding: 16, gap: 14 })}
    >
      <Stack.Screen options={{ title: 'My Garage' }} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={rnStyle({ gap: 6 })}
      >
        {(
          [
            ['watchlist', 'Watchlist'],
            ['likes', 'Likes'],
            ['collections', 'Collections'],
            ['searches', 'Saved Searches'],
            ['recent', 'Recently Viewed'],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            size="sm"
            variant={tab === value ? 'primary' : 'secondary'}
            onPress={() => setTab(value)}
          >
            {label}
          </Button>
        ))}
      </ScrollView>
      {loading ? (
        <Text style={rnStyle({ color: tokens.text })}>Loading saved items…</Text>
      ) : error ? (
        <View>
          <Text style={rnStyle({ color: tokens.error })}>{error}</Text>
          <Button onPress={() => void load()}>Try again</Button>
        </View>
      ) : null}
      {!loading && !error && listings ? (
        <ListingList
          items={listings}
          empty={
            tab === 'likes'
              ? 'No liked cars yet'
              : tab === 'watchlist'
                ? 'No watched cars yet'
                : 'No recently viewed cars yet'
          }
          action={
            tab === 'recent'
              ? undefined
              : (item) => (
                  <Button
                    variant="secondary"
                    onPress={() => void removeSave(tab as 'likes' | 'watchlist', item)}
                  >
                    {tab === 'likes' ? 'Unlike' : 'Stop watching'}
                  </Button>
                )
          }
        />
      ) : null}
      {!loading && !error && tab === 'collections' ? (
        <View style={rnStyle({ gap: 12 })}>
          <Input
            accessibilityLabel="New collection name"
            placeholder="New collection name"
            value={collectionName}
            maxLength={80}
            onChangeText={setCollectionName}
          />
          <Button disabled={!collectionName.trim()} onPress={() => void createCollection()}>
            Create collection
          </Button>
          {!data.collections.length ? (
            <EmptyState title="No collections yet" />
          ) : (
            data.collections.map((collection) => (
              <View
                key={collection.id}
                style={rnStyle({
                  gap: 8,
                  borderWidth: 1,
                  borderColor: tokens.border,
                  borderRadius: 10,
                  padding: 12,
                })}
              >
                <Text style={rnStyle({ color: tokens.text, fontSize: 18, fontWeight: '600' })}>
                  {collection.name} · {collection.itemCount}
                </Text>
                <Input
                  accessibilityLabel={`Rename ${collection.name}`}
                  value={collectionRenames[collection.id] ?? collection.name}
                  maxLength={80}
                  onChangeText={(name) =>
                    setCollectionRenames((current) => ({ ...current, [collection.id]: name }))
                  }
                />
                <Button variant="secondary" onPress={() => void renameCollection(collection)}>
                  Rename collection
                </Button>
                <Button variant="destructive" onPress={() => void deleteCollection(collection.id)}>
                  Delete collection
                </Button>
                <ListingList
                  items={collection.items}
                  empty="No cars in this collection"
                  action={(item) => (
                    <Button
                      variant="secondary"
                      onPress={() => void removeCollectionItem(collection.id, item.listingId)}
                    >
                      Remove
                    </Button>
                  )}
                />
              </View>
            ))
          )}
        </View>
      ) : null}
      {!loading && !error && tab === 'searches' ? (
        <View style={rnStyle({ gap: 12 })}>
          {!data.searches.length ? (
            <EmptyState title="No saved searches yet" />
          ) : (
            data.searches.map((search) => (
              <View
                key={search.id}
                style={rnStyle({
                  gap: 8,
                  borderWidth: 1,
                  borderColor: tokens.border,
                  borderRadius: 10,
                  padding: 12,
                })}
              >
                <Text style={rnStyle({ color: tokens.text, fontSize: 18, fontWeight: '600' })}>
                  {search.name}
                </Text>
                <Text style={rnStyle({ color: tokens.textMuted })}>
                  {searchFilterSummary(search.filters).join(' · ') || 'All cars'}
                </Text>
                <Button onPress={() => void run(search.id)}>Run search</Button>
                <Button variant="secondary" onPress={() => void toggle(search)}>
                  {search.notificationsEnabled ? 'Alerts on' : 'Alerts off'}
                </Button>
                <Button variant="destructive" onPress={() => void removeSearch(search.id)}>
                  Delete
                </Button>
              </View>
            ))
          )}
          {runResults ? <ListingList items={runResults} empty="No current matches" /> : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

function ListingList({
  items,
  empty,
  action,
}: {
  items: SearchResult[];
  empty: string;
  action?: (item: SearchResult) => React.ReactNode;
}) {
  const { tokens } = useTheme();
  if (!items.length)
    return <EmptyState title={empty} description="Browse cars to start building your garage." />;
  return (
    <View style={rnStyle({ gap: 10 })}>
      {items.map((item) => (
        <View
          key={item.listingId}
          style={rnStyle({
            gap: 6,
            borderWidth: 1,
            borderColor: tokens.border,
            borderRadius: 10,
            padding: 12,
          })}
        >
          {item.thumbnailUrl ? (
            <Image
              source={item.thumbnailUrl}
              style={rnStyle({ width: '100%', aspectRatio: 4 / 3, borderRadius: 8 })}
              contentFit="cover"
            />
          ) : null}
          <Link href={{ pathname: '/listings/[id]', params: { id: item.listingId } }}>
            {item.makeName} {item.modelName} {item.derivativeName}
          </Link>
          <Text style={rnStyle({ color: tokens.text })}>
            {money(item.pricePence)} · {item.mileageMiles.toLocaleString('en-GB')} miles
          </Text>
          {action?.(item)}
        </View>
      ))}
    </View>
  );
}
