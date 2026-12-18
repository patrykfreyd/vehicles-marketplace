import { useCallback, useEffect, useRef, useState } from 'react';
import { searchFilterSummary } from '@vehicles-marketplace/utils';
import { CompareLink, CompareToggle } from './compare-selection';
import { Link } from 'expo-router';
import { FlatList, Switch, Text, View } from 'react-native';
import { Button, Input, rnStyle, showToast } from '@vehicles-marketplace/ui-mobile';
import {
  AiMessageResponseSchema,
  SearchRequestSchema,
  SearchResponseSchema,
  type AiMessageResponse,
  type AiSearchFilter,
  type SearchResponse,
  type SearchResult,
} from '@vehicles-marketplace/validation';
import { apiClient } from '../lib/api-client';
import { track } from '../lib/analytics';
import { listingDimensions } from '@vehicles-marketplace/analytics-types';
import { aiSearchUsage, trackSearch } from '@vehicles-marketplace/api-client';
import { useSession } from '../lib/auth-client';
import { useListingImpressions } from '../lib/listing-impressions';

type Mode = 'search' | 'finder' | 'regular';
const cardViewability = { itemVisiblePercentThreshold: 50 };
export function SearchExperience({ initialMode }: { initialMode: Mode }) {
  const { data: session, isPending } = useSession();
  return (
    <SearchForm
      key={session?.user.id ?? 'guest'}
      initialMode={initialMode}
      verified={Boolean(session?.user.emailVerified)}
      authenticated={Boolean(session)}
      pending={isPending}
    />
  );
}

function SearchForm({
  initialMode,
  verified,
  authenticated,
  pending,
}: {
  initialMode: Mode;
  verified: boolean;
  authenticated: boolean;
  pending: boolean;
}) {
  const [mode, setMode] = useState(initialMode);
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [answer, setAnswer] = useState<AiMessageResponse>();
  const [filters, setFilters] = useState<AiSearchFilter & { verifiedOnly?: boolean }>({});
  const [regularResults, setRegularResults] = useState<SearchResponse>();
  const [busy, setBusy] = useState(false);
  const [savedSearchName, setSavedSearchName] = useState('');

  function reset(next: Mode) {
    setMode(next);
    setMessage('');
    setHistory([]);
    setAnswer(undefined);
    setFilters({});
    setRegularResults(undefined);
  }
  async function submit(page = 1) {
    setBusy(true);
    const startedAt = Date.now();
    let usage = {};
    if (mode !== 'regular') track('AI_SEARCH_STARTED', { properties: { mode } });
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 100_000);
    try {
      if (mode === 'regular') {
        const parsed = SearchRequestSchema.safeParse({ ...filters, page });
        if (!parsed.success) {
          showToast('error', 'Check your price, year and mileage filters.');
          return;
        }
        const result = await apiClient.POST('/api/v1/search', {
          body: parsed.data,
          signal: abort.signal,
        });
        if (!result.response.ok) {
          showToast('error', 'Search is unavailable. Please try again.');
          return;
        }
        const data = SearchResponseSchema.parse(result.data);
        setRegularResults(data);
        trackSearch(track, data, mode, parsed.data);
      } else {
        const result = await apiClient.POST(
          mode === 'finder' ? '/api/v1/ai-search/car-finder/message' : '/api/v1/ai-search/message',
          { body: { message, sessionId: answer?.sessionId }, signal: abort.signal },
        );
        usage = aiSearchUsage(result.response);
        if (!result.response.ok) {
          track('AI_SEARCH_FAILED', {
            properties: {
              ...usage,
              mode,
              status: result.response.status,
              latencyMs: Date.now() - startedAt,
            },
          });
          if (result.response.status === 404) setAnswer(undefined);
          showToast(
            'error',
            result.response.status === 429
              ? 'You have reached 60 AI messages per hour. Try regular filters.'
              : result.response.status === 403
                ? 'Verify your email to use AI search.'
                : result.response.status === 401
                  ? 'Log in to use AI search.'
                  : result.response.status === 404
                    ? 'This conversation expired. Send your requirements again to start a new search.'
                    : 'AI Search is having trouble right now — try the regular filters.',
          );
          return;
        }
        const data = AiMessageResponseSchema.parse(result.data);
        track('AI_SEARCH_COMPLETED', {
          searchId: data.searchId,
          properties: {
            ...usage,
            mode,
            latencyMs: Date.now() - startedAt,
          },
        });
        if (data.results) trackSearch(track, data.results, mode, data.filters);
        else if (data.searchId && data.totalMatches !== undefined)
          trackSearch(
            track,
            { searchId: data.searchId, page: 1, pageSize: 100, total: data.totalMatches },
            mode,
            data.filters,
          );
        setAnswer(data);
        setFilters(data.filters);
        setHistory((previous) => [
          ...previous,
          `You: ${message}`,
          data.clarifyingQuestion ??
            data.nextQuestion ??
            'Here are your matches. Tell me what you would like to change.',
        ]);
        setMessage('');
      }
    } catch {
      if (mode !== 'regular')
        track('AI_SEARCH_FAILED', {
          properties: { ...usage, mode, latencyMs: Date.now() - startedAt },
        });
      showToast(
        'error',
        mode === 'regular'
          ? 'Search is unavailable. Please try again.'
          : 'AI Search is having trouble right now — try the regular filters.',
      );
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }
  async function saveSearch() {
    const parsed = SearchRequestSchema.safeParse({ ...filters, page: 1 });
    if (!parsed.success || !savedSearchName.trim()) return;
    const result = await apiClient.POST('/api/v1/saved-searches', {
      body: { name: savedSearchName, filters: parsed.data },
    });
    if (!result.response.ok)
      return showToast(
        'error',
        'Could not save this search. You may have reached the 50-search limit.',
      );
    track('SEARCH_SAVED', {
      searchId: regularResults?.searchId ?? answer?.searchId,
      properties: { mode },
    });
    setSavedSearchName('');
    showToast('success', 'Search saved with alerts on.');
  }
  const results = mode === 'regular' ? regularResults : answer?.results;
  const cards =
    results?.items ??
    (mode === 'finder' ? answer?.recommendations?.map((r) => r.listing) : undefined) ??
    [];
  const impressions = useListingImpressions('search');
  const searchId = results?.searchId ?? answer?.searchId;
  const viewed = useRef<{ searchId?: string; listings: Set<string> }>({ listings: new Set() });
  useEffect(() => {
    viewed.current = { searchId, listings: new Set() };
  }, [searchId]);
  const trackVisibleCards = useCallback(
    ({ viewableItems }: { viewableItems: { item: SearchResult; isViewable: boolean }[] }) => {
      for (const entry of viewableItems) {
        if (!entry.isViewable) continue;
        const item = entry.item;
        impressions.add(item.listingId);
        const { searchId, listings } = viewed.current;
        if (searchId && !listings.has(item.listingId)) {
          listings.add(item.listingId);
          track('LISTING_IMPRESSION', {
            ...listingDimensions(item),
            searchId,
            properties: { surface: 'search' },
          });
        }
      }
    },
    [impressions],
  );
  return (
    <FlatList
      data={cards}
      keyExtractor={(car) => car.listingId}
      contentContainerStyle={rnStyle({ padding: 20, gap: 16 })}
      keyboardShouldPersistTaps="handled"
      viewabilityConfig={cardViewability}
      onViewableItemsChanged={trackVisibleCards}
      ListHeaderComponent={
        <View style={rnStyle({ gap: 16 })}>
          <Text accessibilityRole="header">
            {mode === 'finder' ? 'AI Car Finder' : mode === 'search' ? 'AI Search' : 'Search cars'}
          </Text>
          <Button variant="secondary" disabled={busy} onPress={() => reset('search')}>
            AI Search
          </Button>
          <Button variant="secondary" disabled={busy} onPress={() => reset('finder')}>
            Help me choose
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onPress={() => {
              setMode('regular');
              setRegularResults(undefined);
            }}
          >
            Use regular filters
          </Button>
          {mode !== 'regular' && (
            <Text>
              {mode === 'finder'
                ? 'Tell us your budget, everyday driving needs and priorities.'
                : 'Describe your ideal car, then refine your search.'}{' '}
              Conversations expire after 30 minutes of inactivity.
            </Text>
          )}
          {mode !== 'regular' && !verified ? (
            <View>
              <Text>
                {pending
                  ? 'Checking your account…'
                  : 'AI features require a registered account with a verified email. Regular filters are available to everyone.'}
              </Text>
              <Link href="/login">Log in</Link>
              <Link href="/register">Register</Link>
            </View>
          ) : (
            <>
              {mode !== 'regular' && history.map((text, i) => <Text key={i}>{text}</Text>)}
              {mode === 'regular' ? (
                <>
                  <Text>Model or derivative</Text>
                  <Input
                    accessibilityLabel="Model or derivative"
                    value={filters.query ?? ''}
                    onChangeText={(query) => setFilters({ ...filters, query: query || undefined })}
                  />
                  <Text>Maximum price (£)</Text>
                  <Input
                    accessibilityLabel="Maximum price in pounds"
                    keyboardType="numeric"
                    value={
                      filters.maxPricePence === undefined ? '' : String(filters.maxPricePence / 100)
                    }
                    onChangeText={(value) =>
                      setFilters({
                        ...filters,
                        maxPricePence: value ? Math.round(Number(value) * 100) : undefined,
                      })
                    }
                  />
                  <Text>Earliest year</Text>
                  <Input
                    accessibilityLabel="Earliest year"
                    keyboardType="numeric"
                    value={filters.minYear === undefined ? '' : String(filters.minYear)}
                    onChangeText={(value) =>
                      setFilters({ ...filters, minYear: value ? Number(value) : undefined })
                    }
                  />
                  <Text>Maximum mileage</Text>
                  <Input
                    accessibilityLabel="Maximum mileage"
                    keyboardType="numeric"
                    value={filters.maxMileage === undefined ? '' : String(filters.maxMileage)}
                    onChangeText={(value) =>
                      setFilters({ ...filters, maxMileage: value ? Number(value) : undefined })
                    }
                  />
                  <View style={rnStyle({ flexDirection: 'row', alignItems: 'center', gap: 8 })}>
                    <Text>Verified vehicles only</Text>
                    <Switch
                      accessibilityLabel="Verified vehicles only"
                      value={filters.verifiedOnly ?? false}
                      onValueChange={(value) =>
                        setFilters({ ...filters, verifiedOnly: value || undefined })
                      }
                    />
                  </View>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onPress={() => {
                      setFilters({});
                      setRegularResults(undefined);
                    }}
                  >
                    Clear all filters
                  </Button>
                </>
              ) : (
                <Input
                  accessibilityLabel="Your message"
                  value={message}
                  maxLength={2000}
                  onChangeText={setMessage}
                  placeholder="A petrol estate under £30,000…"
                  multiline
                />
              )}
              <Button
                disabled={busy || (mode !== 'regular' && !message.trim())}
                onPress={() => void submit()}
              >
                {busy ? 'Searching…' : mode === 'regular' ? 'Search' : 'Send'}
              </Button>
              {mode !== 'regular' && (
                <Button variant="secondary" disabled={busy} onPress={() => reset(mode)}>
                  Start a new conversation
                </Button>
              )}
            </>
          )}
          {searchFilterSummary(filters).map((text) => (
            <Text key={text}>{text}</Text>
          ))}
          {mode === 'finder' && answer?.recommendations && (
            <Text>
              Ranked {answer.candidateCount} of {answer.totalMatches} matching listings (up to 100
              recent matches). Scores reflect stated priorities, not vehicle condition or guaranteed
              suitability.
            </Text>
          )}
          {(results || (mode === 'finder' && answer?.recommendations)) && (
            <Text accessibilityLiveRegion="polite">
              {cards.length
                ? `${results?.total ?? cards.length} results`
                : 'No matching listings. Try changing your requirements.'}
            </Text>
          )}
          {results &&
            (authenticated ? (
              <>
                <Input
                  accessibilityLabel="Saved search name"
                  placeholder="Name this search"
                  maxLength={80}
                  value={savedSearchName}
                  onChangeText={setSavedSearchName}
                />
                <Button disabled={!savedSearchName.trim()} onPress={() => void saveSearch()}>
                  Save search
                </Button>
              </>
            ) : (
              <View>
                <Text>Log in to save this search and enable alerts.</Text>
                <Link href="/login">Log in</Link>
              </View>
            ))}
          <CompareLink />
        </View>
      }
      renderItem={({ item: car, index }) => (
        <View
          key={car.listingId}
          style={rnStyle({ padding: 12, borderWidth: 1, borderRadius: 8, gap: 6 })}
        >
          <Text accessibilityRole="header">
            <Link
              href={{ pathname: '/listings/[id]', params: { id: car.listingId } }}
              onPress={() =>
                track('SEARCH_RESULT_CLICKED', {
                  ...listingDimensions(car),
                  searchId: results?.searchId ?? answer?.searchId,
                  properties: {
                    mode,
                    distanceMiles: car.distanceMiles,
                    position: ((results?.page ?? 1) - 1) * (results?.pageSize ?? 0) + index + 1,
                  },
                })
              }
            >
              {car.makeName} {car.modelName} {car.derivativeName}
            </Link>
          </Text>
          {car.verifiedVehicle && <Text>✓ Verified Vehicle</Text>}
          <Text>
            £{(car.pricePence / 100).toLocaleString('en-GB')} ·{' '}
            {car.mileageMiles.toLocaleString('en-GB')} miles
          </Text>
          <Text>
            {car.bodyStyle} · {car.fuel}
            {car.powerBhp !== null ? ` · ${car.powerBhp} bhp` : ''}
          </Text>
          <CompareToggle listingId={car.listingId} />
          {mode === 'finder' &&
            answer?.recommendations
              ?.filter((r) => r.listing.listingId === car.listingId)
              .map((r) => (
                <Text key={car.listingId}>
                  {r.matchScore}% match. {r.reasoning}
                </Text>
              ))}
        </View>
      )}
      ListFooterComponent={
        <View style={rnStyle({ gap: 16 })}>
          {results && mode === 'regular' && (
            <>
              <Button
                disabled={busy || results.page <= 1}
                onPress={() => void submit(results.page - 1)}
              >
                Previous
              </Button>
              <Text>
                Page {results.page} of {results.totalPages}
              </Text>
              <Button
                disabled={busy || results.page >= results.totalPages}
                onPress={() => void submit(results.page + 1)}
              >
                Next
              </Button>
            </>
          )}
          {results && mode !== 'regular' && results.totalPages > 1 && (
            <Text>Use regular filters to browse all matching listings.</Text>
          )}
        </View>
      }
    />
  );
}
