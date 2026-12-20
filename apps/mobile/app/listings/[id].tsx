import { useCallback, useEffect, useState } from 'react';
import { Link, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { AppState, ScrollView, Text, View } from 'react-native';
import { VehicleDetail, Button, useTheme, rnStyle } from '@vehicles-marketplace/ui-mobile';
import {
  VehicleDetailResponseSchema,
  SearchResponseSchema,
  AskVehicleAiResponseSchema,
  RecommendationQuerySchema,
  type RecommendationContext,
  type VehicleDetailResponse,
  type SearchResult,
} from '@vehicles-marketplace/validation';
import { money } from '@vehicles-marketplace/utils';
import { startConversation } from '@vehicles-marketplace/api-client/messaging';
import { apiClient } from '../../lib/api-client';
import { track } from '../../lib/analytics';
import {
  detailDimensions,
  recommendationParams,
  startListingDwell,
  trackDetailPhoto,
  trackDetailSection,
  useListingSaves,
} from '@vehicles-marketplace/api-client';
import { useSession } from '../../lib/auth-client';
import { ReportButton, BlockUserButton } from '../../components/moderation-actions';
import { CollectionPicker } from '../../components/collection-picker';
import { CompareLink, CompareToggle } from '../../components/compare-selection';

export default function Page() {
  const params = useLocalSearchParams<{ id: string }>();
  const { id } = params;
  const { data: session, isPending } = useSession();
  if (isPending) return <Text>Loading account…</Text>;
  if (!session)
    return (
      <View>
        <Text>Sign in to view this vehicle.</Text>
        <Link href="/login">Log in</Link>
      </View>
    );
  return (
    <Detail
      key={`${id}:${session.user.id}`}
      id={id}
      userId={session.user.id}
      verified={Boolean(session.user.emailVerified)}
      recommendation={RecommendationQuerySchema.safeParse(params).data}
    />
  );
}
function Detail({
  id,
  userId,
  verified,
  recommendation,
}: {
  id: string;
  userId: string;
  verified: boolean;
  recommendation?: RecommendationContext;
}) {
  const router = useRouter();
  const { tokens } = useTheme();
  const [detail, setDetail] = useState<VehicleDetailResponse>();
  const [similar, setSimilar] = useState<SearchResult[]>([]);
  const [similarError, setSimilarError] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [opening, setOpening] = useState(false);
  const [messageError, setMessageError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const result = await apiClient.GET('/api/v1/listings/{id}/detail', {
          params: { path: { id } },
          signal: controller.signal,
        });
        if (!result.response.ok)
          throw new Error(
            result.response.status === 404
              ? 'This listing is no longer available.'
              : 'Unable to load vehicle.',
          );
        if (!controller.signal.aborted) {
          const loaded = VehicleDetailResponseSchema.parse(result.data);
          track('LISTING_VIEW', detailDimensions(loaded));
          setDetail(loaded);
          void apiClient
            .POST('/api/v1/listings/{id}/view', { params: { path: { id } } })
            .catch(() => {});
        }
      } catch (e) {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : 'Unable to load vehicle.');
      }
    })();
    void (async () => {
      try {
        const result = await apiClient.GET('/api/v1/listings/{id}/similar', {
          params: { path: { id } },
          signal: controller.signal,
        });
        if (!result.response.ok) throw new Error();
        if (!controller.signal.aborted) setSimilar(SearchResponseSchema.parse(result.data).items);
      } catch {
        if (!controller.signal.aborted) setSimilarError('Similar cars are currently unavailable.');
      }
    })();
    return () => controller.abort();
  }, [id, attempt]);

  useFocusEffect(
    useCallback(() => {
      if (!detail) return;
      let stop: (() => void) | undefined;
      const update = (active: boolean) => {
        stop?.();
        if (active) stop = startListingDwell(track, detailDimensions(detail));
      };
      update(AppState.currentState === 'active' || AppState.currentState === null);
      const subscription = AppState.addEventListener('change', (state) =>
        update(state === 'active'),
      );
      return () => {
        subscription.remove();
        stop?.();
      };
    }, [detail]),
  );

  async function openConversation(intent?: 'offer' | 'viewing') {
    setOpening(true);
    setMessageError('');
    try {
      const conversation = await startConversation(apiClient, id);
      if (!intent)
        track('MESSAGE_STARTED', {
          ...(detail ? detailDimensions(detail) : { listingId: id }),
          properties: { conversationId: conversation.id },
        });
      router.push({
        pathname: '/messages/[id]',
        params: { id: conversation.id, intent, ...recommendationParams(recommendation) },
      });
    } catch (failure) {
      setMessageError(
        failure instanceof Error ? failure.message : 'Unable to open the conversation.',
      );
    } finally {
      setOpening(false);
    }
  }

  return (
    <ScrollView
      style={rnStyle({ backgroundColor: tokens.background })}
      contentContainerStyle={rnStyle({ padding: 16, gap: 20 })}
    >
      <Link href="/search">Back to search</Link>
      {error ? (
        <>
          <Text accessibilityRole="alert" style={rnStyle({ color: tokens.text })}>
            {error}
          </Text>
          <Button
            onPress={() => {
              setError('');
              setSimilarError('');
              setAttempt((a) => a + 1);
            }}
          >
            Retry
          </Button>
        </>
      ) : !detail ? (
        <Text>Loading vehicle…</Text>
      ) : (
        <>
          {detail.listing.status === 'SUSPENDED' && (
            <Link href="/support" style={rnStyle({ color: tokens.text })}>
              This advert is suspended. Contact support.
            </Link>
          )}
          <VehicleDetail
            detail={detail}
            verified={verified}
            onPhotoView={(group, position) =>
              trackDetailPhoto(track, detailDimensions(detail), group, position)
            }
            onSectionView={(section) =>
              trackDetailSection(track, detailDimensions(detail), section)
            }
            savedAction={
              ['LIVE', 'RESERVED'].includes(detail.listing.status) && (
                <ListingSaves detail={detail} recommendation={recommendation} />
              )
            }
            compareAction={
              ['LIVE', 'RESERVED'].includes(detail.listing.status) && (
                <>
                  <CompareToggle listingId={id} />
                  <CompareLink />
                </>
              )
            }
            messageAction={
              !(detail.viewerCanManage ?? detail.listing.sellerId === userId) &&
              ['LIVE', 'RESERVED'].includes(detail.listing.status) && (
                <View style={rnStyle({ gap: 8 })}>
                  <Button disabled={opening} onPress={() => openConversation()}>
                    {opening ? 'Opening…' : 'Message seller'}
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={opening}
                    onPress={() => openConversation('offer')}
                  >
                    Make an offer
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={opening}
                    onPress={() => openConversation('viewing')}
                  >
                    Request a viewing
                  </Button>
                  {detail.sellerSummary.dealerId && (
                    <Link
                      href={{
                        pathname: '/dealers/[id]',
                        params: { id: detail.sellerSummary.dealerId },
                      }}
                    >
                      View dealer profile{' '}
                      {detail.sellerSummary.rating != null
                        ? detail.sellerSummary.rating.toFixed(1) +
                          ' (' +
                          detail.sellerSummary.reviewCount +
                          ' reviews)'
                        : ''}
                    </Link>
                  )}
                  <ReportButton entityType="LISTING" entityId={id} label="Report listing" />
                  <ReportButton
                    entityType="USER"
                    entityId={detail.listing.sellerId}
                    label="Report seller"
                  />
                  <BlockUserButton userId={detail.listing.sellerId} />
                  {messageError && (
                    <Text accessibilityRole="alert" style={rnStyle({ color: tokens.text })}>
                      {messageError}
                    </Text>
                  )}
                </View>
              )
            }
            onAsk={async (question) => {
              const result = await apiClient.POST('/api/v1/listings/{id}/ask-ai', {
                params: { path: { id } },
                body: { question },
              });
              if (!result.response.ok)
                throw new Error(
                  result.response.status === 429
                    ? 'You have reached 30 questions about this listing per hour.'
                    : result.response.status === 403
                      ? 'Verify your email to ask AI.'
                      : 'AI is currently unavailable. Please try again.',
                );
              return AskVehicleAiResponseSchema.parse(result.data).answer;
            }}
          />
          <CollectionPicker listingId={id} />
          <Text accessibilityRole="header" style={rnStyle({ color: tokens.text, fontSize: 22 })}>
            Similar cars
          </Text>
          {similarError || !similar.length ? (
            <Text style={rnStyle({ color: tokens.text })}>
              {similarError || 'No similar live listings found.'}
            </Text>
          ) : null}
          {similar.map((car) => (
            <Link
              key={car.listingId}
              href={{ pathname: '/listings/[id]', params: { id: car.listingId } }}
            >
              {car.makeName} {car.derivativeName} · {money(car.pricePence)} ·{' '}
              {car.mileageMiles.toLocaleString('en-GB')} miles
            </Link>
          ))}
        </>
      )}
    </ScrollView>
  );
}

function ListingSaves({
  detail,
  recommendation,
}: {
  detail: VehicleDetailResponse;
  recommendation?: RecommendationContext;
}) {
  const { state, busy, error, toggle } = useListingSaves(
    apiClient,
    detail.listing.id,
    detailDimensions(detail),
    track,
    recommendation,
  );
  return (
    <>
      <Button
        variant="secondary"
        disabled={!state || busy}
        accessibilityState={{ selected: state?.liked }}
        onPress={() => void toggle('like')}
      >
        {state?.liked ? 'Unlike' : 'Like'}
      </Button>
      <Button
        variant="secondary"
        disabled={!state || busy}
        accessibilityState={{ selected: state?.watched }}
        onPress={() => void toggle('watch')}
      >
        {state?.watched ? 'Unwatch' : 'Watch'}
      </Button>
      {error && <Text accessibilityRole="alert">{error}</Text>}
    </>
  );
}
