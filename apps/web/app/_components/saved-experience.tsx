'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Button,
  EmptyState,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  showToast,
} from '@vehicles-marketplace/ui-web';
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
import { apiClient } from '../_lib/api-client';
import { useSession } from '../_lib/auth-client';

type Tab = 'watchlist' | 'likes' | 'collections' | 'searches' | 'recent';

interface SavedData {
  watchlist: SearchResult[];
  likes: SearchResult[];
  collections: Collection[];
  searches: SavedSearch[];
  recent: SearchResult[];
}

const emptyData: SavedData = {
  watchlist: [],
  likes: [],
  collections: [],
  searches: [],
  recent: [],
};

function message(error: unknown, fallback: string) {
  return ApiErrorSchema.safeParse(error).data?.message ?? fallback;
}

export function SavedExperience() {
  const { data: session, isPending } = useSession();
  if (isPending)
    return (
      <main className="p-8" role="status">
        Loading your garage…
      </main>
    );
  if (!session)
    return (
      <main className="mx-auto max-w-3xl p-8">
        <EmptyState
          title="Log in to see your saved cars"
          description="Likes, watchlists, collections and saved searches sync across your devices."
          action={
            <Link href="/login" className="underline">
              Log in
            </Link>
          }
        />
      </main>
    );
  return <Garage key={session.user.id} />;
}

function Garage() {
  const [tab, setTab] = useState<Tab>('watchlist');
  const [data, setData] = useState<SavedData>(emptyData);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [collectionName, setCollectionName] = useState('');
  const [rename, setRename] = useState<Record<string, string>>({});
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
      if (failed) throw new Error(message(failed.error, 'Could not load your saved items.'));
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

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function removeSave(kind: 'watchlist' | 'likes', listing: SearchResult) {
    setData((current) => ({
      ...current,
      [kind]: current[kind].filter((item) => item.listingId !== listing.listingId),
    }));
    const path = kind === 'likes' ? '/api/v1/listings/{id}/like' : '/api/v1/listings/{id}/watch';
    try {
      const result = await apiClient.DELETE(path, { params: { path: { id: listing.listingId } } });
      if (!result.response.ok) throw new Error(message(result.error, 'Could not update this car.'));
    } catch (cause) {
      setData((current) => ({ ...current, [kind]: [listing, ...current[kind]] }));
      showToast('error', cause instanceof Error ? cause.message : 'Could not update this car.');
    }
  }

  async function createCollection() {
    if (!collectionName.trim()) return;
    const result = await apiClient.POST('/api/v1/collections', { body: { name: collectionName } });
    if (!result.response.ok)
      return showToast('error', message(result.error, 'Could not create collection.'));
    setCollectionName('');
    showToast('success', 'Collection created.');
    await load();
  }

  async function renameCollection(collection: Collection) {
    const name = (rename[collection.id] ?? collection.name).trim();
    const result = await apiClient.PATCH('/api/v1/collections/{id}', {
      params: { path: { id: collection.id } },
      body: { name },
    });
    if (!result.response.ok)
      return showToast('error', message(result.error, 'Could not rename collection.'));
    await load();
  }

  async function deleteCollection(id: string) {
    const previous = data.collections;
    setData((current) => ({
      ...current,
      collections: current.collections.filter((item) => item.id !== id),
    }));
    const result = await apiClient.DELETE('/api/v1/collections/{id}', { params: { path: { id } } });
    if (!result.response.ok) {
      setData((current) => ({ ...current, collections: previous }));
      showToast('error', message(result.error, 'Could not delete collection.'));
    }
  }

  async function removeCollectionItem(collectionId: string, listingId: string) {
    const previous = data.collections;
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
    const result = await apiClient.DELETE('/api/v1/collections/{id}/items/{listingId}', {
      params: { path: { id: collectionId, listingId } },
    });
    if (!result.response.ok) {
      setData((current) => ({ ...current, collections: previous }));
      showToast('error', message(result.error, 'Could not remove this car.'));
    }
  }

  async function toggleNotifications(savedSearch: SavedSearch) {
    const enabled = !savedSearch.notificationsEnabled;
    setData((current) => ({
      ...current,
      searches: current.searches.map((item) =>
        item.id === savedSearch.id ? { ...item, notificationsEnabled: enabled } : item,
      ),
    }));
    const result = await apiClient.PATCH('/api/v1/saved-searches/{id}', {
      params: { path: { id: savedSearch.id } },
      body: { notificationsEnabled: enabled },
    });
    if (!result.response.ok) {
      setData((current) => ({
        ...current,
        searches: current.searches.map((item) => (item.id === savedSearch.id ? savedSearch : item)),
      }));
      showToast('error', message(result.error, 'Could not update alerts.'));
    }
  }

  async function deleteSearch(id: string) {
    const previous = data.searches;
    setData((current) => ({
      ...current,
      searches: current.searches.filter((item) => item.id !== id),
    }));
    const result = await apiClient.DELETE('/api/v1/saved-searches/{id}', {
      params: { path: { id } },
    });
    if (!result.response.ok) {
      setData((current) => ({ ...current, searches: previous }));
      showToast('error', message(result.error, 'Could not delete saved search.'));
    }
  }

  async function runSearch(id: string) {
    const result = await apiClient.GET('/api/v1/saved-searches/{id}/run', {
      params: { path: { id } },
    });
    if (!result.response.ok)
      return showToast('error', message(result.error, 'Could not run saved search.'));
    setRunResults(SavedSearchRunResponseSchema.parse(result.data).items);
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div className="flex items-center justify-between gap-4">
        <div>
          <Link href="/" className="underline">
            Home
          </Link>
          <h1 className="text-3xl font-semibold">My Garage</h1>
        </div>
        <Button variant="secondary" onClick={() => void load()}>
          Refresh
        </Button>
      </div>
      {error ? (
        <div role="alert" className="space-y-2">
          <p>{error}</p>
          <Button onClick={() => void load()}>Try again</Button>
        </div>
      ) : loading ? (
        <p role="status">Loading saved items…</p>
      ) : (
        <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
          <TabsList className="flex max-w-full overflow-x-auto">
            <TabsTrigger value="watchlist">Watchlist</TabsTrigger>
            <TabsTrigger value="likes">Likes</TabsTrigger>
            <TabsTrigger value="collections">Collections</TabsTrigger>
            <TabsTrigger value="searches">Saved Searches</TabsTrigger>
            <TabsTrigger value="recent">Recently Viewed</TabsTrigger>
          </TabsList>
          <TabsContent value="watchlist">
            <ListingList
              items={data.watchlist}
              empty="No watched cars yet"
              action={(item) => (
                <Button variant="secondary" onClick={() => void removeSave('watchlist', item)}>
                  Stop watching
                </Button>
              )}
            />
          </TabsContent>
          <TabsContent value="likes">
            <ListingList
              items={data.likes}
              empty="No liked cars yet"
              action={(item) => (
                <Button variant="secondary" onClick={() => void removeSave('likes', item)}>
                  Unlike
                </Button>
              )}
            />
          </TabsContent>
          <TabsContent value="recent">
            <ListingList items={data.recent} empty="No recently viewed cars yet" />
          </TabsContent>
          <TabsContent value="collections" className="space-y-5">
            <div className="flex max-w-lg gap-2">
              <Input
                aria-label="New collection name"
                placeholder="New collection name"
                value={collectionName}
                maxLength={80}
                onChange={(event) => setCollectionName(event.target.value)}
              />
              <Button disabled={!collectionName.trim()} onClick={() => void createCollection()}>
                Create
              </Button>
            </div>
            {!data.collections.length ? (
              <EmptyState
                title="No collections yet"
                description="Create one to organise cars for different shortlists."
              />
            ) : (
              data.collections.map((collection) => (
                <section key={collection.id} className="space-y-3 rounded-xl border p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      aria-label={`Rename ${collection.name}`}
                      value={rename[collection.id] ?? collection.name}
                      maxLength={80}
                      onChange={(event) =>
                        setRename((current) => ({
                          ...current,
                          [collection.id]: event.target.value,
                        }))
                      }
                    />
                    <Button variant="secondary" onClick={() => void renameCollection(collection)}>
                      Rename
                    </Button>
                    <Button
                      variant="destructive"
                      onClick={() => void deleteCollection(collection.id)}
                    >
                      Delete
                    </Button>
                    <span>{collection.itemCount} cars</span>
                  </div>
                  <ListingList
                    items={collection.items}
                    empty="No cars in this collection"
                    action={(item) => (
                      <Button
                        variant="secondary"
                        onClick={() => void removeCollectionItem(collection.id, item.listingId)}
                      >
                        Remove
                      </Button>
                    )}
                  />
                </section>
              ))
            )}
          </TabsContent>
          <TabsContent value="searches" className="space-y-4">
            {!data.searches.length ? (
              <EmptyState
                title="No saved searches yet"
                description="Run a search, then save it to get back to the same filters."
              />
            ) : (
              data.searches.map((savedSearch) => (
                <article key={savedSearch.id} className="space-y-2 rounded-xl border p-4">
                  <h2 className="text-lg font-semibold">{savedSearch.name}</h2>
                  <p>{searchFilterSummary(savedSearch.filters).join(' · ') || 'All cars'}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => void runSearch(savedSearch.id)}>Run search</Button>
                    <Button
                      variant="secondary"
                      onClick={() => void toggleNotifications(savedSearch)}
                    >
                      {savedSearch.notificationsEnabled ? 'Alerts on' : 'Alerts off'}
                    </Button>
                    <Button variant="destructive" onClick={() => void deleteSearch(savedSearch.id)}>
                      Delete
                    </Button>
                  </div>
                </article>
              ))
            )}
            {runResults && (
              <section className="space-y-2">
                <h2 className="text-xl font-semibold">Search results</h2>
                <ListingList items={runResults} empty="No current matches" />
              </section>
            )}
          </TabsContent>
        </Tabs>
      )}
    </main>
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
  if (!items.length)
    return <EmptyState title={empty} description="Browse cars to start building your garage." />;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <article key={item.listingId} className="space-y-2 rounded-xl border p-4">
          {item.thumbnailUrl ? (
            <img
              src={item.thumbnailUrl}
              alt=""
              className="aspect-[4/3] w-full rounded-lg object-cover"
            />
          ) : null}
          <h2 className="font-semibold">
            <Link href={`/listings/${item.listingId}`}>
              {item.makeName} {item.modelName} {item.derivativeName}
            </Link>
          </h2>
          <p>
            {money(item.pricePence)} · {item.mileageMiles.toLocaleString('en-GB')} miles
          </p>
          {action?.(item)}
        </article>
      ))}
    </div>
  );
}
