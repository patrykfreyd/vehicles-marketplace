'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { VehicleDetail, Button } from '@vehicles-marketplace/ui-web';
import {
  VehicleDetailResponseSchema,
  SearchResponseSchema,
  AskVehicleAiResponseSchema,
  type RecommendationContext,
  type VehicleDetailResponse,
  type SearchResult,
} from '@vehicles-marketplace/validation';
import { money } from '@vehicles-marketplace/utils';
import { apiClient } from '../_lib/api-client';
import { track } from '../_lib/analytics';
import {
  detailDimensions,
  startListingDwell,
  trackDetailPhoto,
  trackDetailSection,
  useListingSaves,
} from '@vehicles-marketplace/api-client';
import { useSession } from '../_lib/auth-client';
import { CollectionPicker } from './collection-picker';
import { CompareLink, CompareToggle } from './compare-selection';
import { ReportButton, BlockUserButton } from './moderation-actions';
import { MessageSeller } from './message-seller';

export function VehicleDetailPage({
  id,
  publicPreview,
  derivativeId,
  recommendation,
}: {
  id: string;
  publicPreview?: ReactNode;
  derivativeId?: string;
  recommendation?: RecommendationContext;
}) {
  const { data: session, isPending } = useSession();
  const showingPublicPreview = Boolean(publicPreview) && !session && !isPending;
  const viewedPreview = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (showingPublicPreview && viewedPreview.current !== id) {
      viewedPreview.current = id;
      track('LISTING_VIEW', { listingId: id, derivativeId });
      void apiClient
        .POST('/api/v1/listings/{id}/view', { params: { path: { id } } })
        .catch(() => {});
    }
  }, [derivativeId, id, showingPublicPreview]);
  if (isPending) return publicPreview ?? <p role="status">Loading account…</p>;
  if (!session)
    return (
      publicPreview ?? (
        <main className="p-8">
          <p>Sign in to view this vehicle.</p>
          <Link href="/login">Log in</Link>
        </main>
      )
    );
  return (
    <Detail
      key={`${id}:${session.user.id}`}
      id={id}
      userId={session.user.id}
      verified={Boolean(session.user.emailVerified)}
      publicPreview={publicPreview}
      recommendation={recommendation}
    />
  );
}
function Detail({
  id,
  userId,
  verified,
  publicPreview,
  recommendation,
}: {
  id: string;
  userId: string;
  verified: boolean;
  publicPreview?: ReactNode;
  recommendation?: RecommendationContext;
}) {
  const [detail, setDetail] = useState<VehicleDetailResponse>();
  const [similar, setSimilar] = useState<SearchResult[]>([]);
  const [similarError, setSimilarError] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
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
              : 'Unable to load this vehicle. Please try again.',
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
  useEffect(() => {
    if (!detail) return;
    let stop: (() => void) | undefined;
    const update = () => {
      stop?.();
      if (document.visibilityState === 'visible')
        stop = startListingDwell(track, detailDimensions(detail));
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      stop?.();
      document.removeEventListener('visibilitychange', update);
    };
  }, [detail]);
  if (!detail && !error && publicPreview) return publicPreview;
  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8">
      <Link href="/search" className="underline">
        Back to search
      </Link>
      {error ? (
        <div role="alert">
          <p>{error}</p>
          <Button
            onClick={() => {
              setError('');
              setSimilarError('');
              setAttempt((a) => a + 1);
            }}
          >
            Retry
          </Button>
        </div>
      ) : !detail ? (
        <p role="status">Loading vehicle…</p>
      ) : (
        <>
          {detail.listing.status === 'SUSPENDED' && (
            <p role="status">
              This advert is suspended.{' '}
              <Link href="/support" className="underline">
                Contact support
              </Link>
            </p>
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
                <>
                  <MessageSeller listingId={id} recommendation={recommendation} />
                  {detail.sellerSummary.dealerId && (
                    <Link className="underline" href={'/dealers/' + detail.sellerSummary.dealerId}>
                      View dealer profile{' '}
                      {detail.sellerSummary.rating != null
                        ? '? ' +
                          detail.sellerSummary.rating.toFixed(1) +
                          ' (' +
                          detail.sellerSummary.reviewCount +
                          ' reviews)'
                        : ''}
                    </Link>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <ReportButton entityType="LISTING" entityId={id} label="Report listing" />
                    <ReportButton
                      entityType="USER"
                      entityId={detail.listing.sellerId}
                      label="Report seller"
                    />
                    <BlockUserButton userId={detail.listing.sellerId} />
                  </div>
                </>
              )
            }
            onAsk={async (question) => {
              const result = await apiClient.POST('/api/v1/listings/{id}/ask-ai', {
                params: { path: { id } },
                body: { question },
                signal: AbortSignal.timeout(60000),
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
          <section>
            <h2 className="mb-4 text-2xl font-semibold">Similar cars</h2>
            {similarError || (!similar.length && 'No similar live listings found.')}
            <div className="grid gap-4 sm:grid-cols-3">
              {similar.map((car) => (
                <Link
                  key={car.listingId}
                  href={`/listings/${car.listingId}`}
                  className="space-y-2 rounded-xl border p-4"
                >
                  {car.thumbnailUrl && (
                    <img
                      src={car.thumbnailUrl}
                      alt={car.derivativeName}
                      className="aspect-[4/3] w-full rounded-lg object-cover"
                    />
                  )}
                  <h3 className="font-semibold">
                    {car.makeName} {car.derivativeName}
                  </h3>
                  <p>
                    {money(car.pricePence)} · {car.mileageMiles.toLocaleString('en-GB')} miles
                  </p>
                </Link>
              ))}
            </div>
          </section>
        </>
      )}
    </main>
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
        aria-pressed={state?.liked}
        onClick={() => void toggle('like')}
      >
        {state?.liked ? 'Unlike' : 'Like'}
      </Button>
      <Button
        variant="secondary"
        disabled={!state || busy}
        aria-pressed={state?.watched}
        onClick={() => void toggle('watch')}
      >
        {state?.watched ? 'Unwatch' : 'Watch'}
      </Button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
