import { useEffect, useState } from 'react';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { VehicleDetail, Button, useTheme, rnStyle } from '@vehicles-marketplace/ui-mobile';
import {
  VehicleDetailResponseSchema,
  SearchResponseSchema,
  AskVehicleAiResponseSchema,
  type VehicleDetailResponse,
  type SearchResult,
} from '@vehicles-marketplace/validation';
import { money } from '@vehicles-marketplace/utils';
import { startConversation } from '@vehicles-marketplace/api-client/messaging';
import { apiClient } from '../../lib/api-client';
import { useSession } from '../../lib/auth-client';
import { CollectionPicker } from '../../components/collection-picker';
import { CompareLink, CompareToggle } from '../../components/compare-selection';

export default function Page() {
  const { id } = useLocalSearchParams<{ id: string }>();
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
    />
  );
}
function Detail({ id, userId, verified }: { id: string; userId: string; verified: boolean }) {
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
          setDetail(VehicleDetailResponseSchema.parse(result.data));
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

  async function openConversation(intent?: 'offer' | 'viewing') {
    setOpening(true);
    setMessageError('');
    try {
      const conversation = await startConversation(apiClient, id);
      router.push({ pathname: '/messages/[id]', params: { id: conversation.id, intent } });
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
          <VehicleDetail
            detail={detail}
            verified={verified}
            compareAction={
              ['LIVE', 'RESERVED'].includes(detail.listing.status) && (
                <>
                  <CompareToggle listingId={id} />
                  <CompareLink />
                </>
              )
            }
            messageAction={
              detail.listing.sellerId !== userId &&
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
