import { useCallback, useEffect, useState } from 'react';
import { Link, useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { Button, Input, rnStyle, useTheme } from '@vehicles-marketplace/ui-mobile';
import { Image } from 'expo-image';
import { money } from '@vehicles-marketplace/utils';
import { checked, errorMessage } from '@vehicles-marketplace/advert-wizard';
import {
  DealerProfileSchema,
  DealerReviewPageSchema,
  DealerMembershipSchema,
  SearchResponseSchema,
} from '@vehicles-marketplace/validation';
import type { z } from 'zod';
import { Copy, Panel, Alert } from '../../components/advert-wizard/shared';
import { ReportButton } from '../../components/moderation-actions';
import { apiClient } from '../../lib/api-client';
import { useSession } from '../../lib/auth-client';

export default function DealerProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: session } = useSession();
  const { tokens } = useTheme();
  const [profile, setProfile] = useState<z.infer<typeof DealerProfileSchema>>();
  const [reviews, setReviews] = useState<z.infer<typeof DealerReviewPageSchema>>();
  const [stock, setStock] = useState<z.infer<typeof SearchResponseSchema>>();
  const [role, setRole] = useState<string>();
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [reply, setReply] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const params = { path: { id } };
  const loadReviews = useCallback(
    async (page = 1) => {
      setReviews(
        DealerReviewPageSchema.parse(
          checked(
            await apiClient.GET('/api/v1/dealers/{id}/reviews', {
              params: { path: { id }, query: { page } },
            }),
          ),
        ),
      );
    },
    [id],
  );
  const loadStock = useCallback(
    async (page = 1) => {
      setStock(
        SearchResponseSchema.parse(
          checked(
            await apiClient.GET('/api/v1/dealers/{id}/stock', {
              params: { path: { id }, query: { page } },
            }),
          ),
        ),
      );
    },
    [id],
  );
  const refresh = useCallback(async () => {
    setProfile(
      DealerProfileSchema.parse(
        checked(await apiClient.GET('/api/v1/dealers/{id}', { params: { path: { id } } })),
      ),
    );
    await loadReviews();
  }, [id, loadReviews]);
  useEffect(() => {
    void Promise.resolve()
      .then(() => Promise.all([refresh(), loadStock()]))
      .catch((error) => setError(errorMessage(error)));
  }, [refresh, loadStock, session]);
  useEffect(() => {
    if (session)
      void apiClient
        .GET('/api/v1/dealers/me')
        .then((result) =>
          setRole(
            DealerMembershipSchema.array()
              .parse(checked(result))
              .find((member) => member.dealerId === id)?.role,
          ),
        )
        .catch(() => {});
  }, [id, session]);
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <ScrollView
      contentContainerStyle={rnStyle({ padding: 16, gap: 14, backgroundColor: tokens.background })}
    >
      <Alert>{error}</Alert>
      {!profile ? (
        <Copy>Loading dealer...</Copy>
      ) : (
        <>
          <Panel>
            {profile.logoUrl && (
              <Image
                source={{ uri: profile.logoUrl }}
                style={rnStyle({ width: 80, height: 80 })}
                contentFit="contain"
              />
            )}
            <Copy kind="title">{profile.businessName}</Copy>
            {profile.verifiedAt && <Copy>Companies House verified</Copy>}
            <Copy>
              {profile.rating === null
                ? 'No reviews yet'
                : profile.rating.toFixed(1) + ' / 5 - ' + profile.reviewCount + ' reviews'}
            </Copy>
            {profile.description && <Copy>{profile.description}</Copy>}
          </Panel>
          <Panel>
            <Copy kind="heading">Stock ({stock?.total ?? 0})</Copy>
            {stock?.items.map((car) => (
              <View key={car.listingId} style={rnStyle({ gap: 5 })}>
                {car.thumbnailUrl && (
                  <Image
                    source={{ uri: car.thumbnailUrl }}
                    style={rnStyle({ height: 140, width: '100%' })}
                    contentFit="cover"
                  />
                )}
                <Link href={{ pathname: '/listings/[id]', params: { id: car.listingId } }}>
                  {car.title || car.derivativeName}
                </Link>
                <Copy>
                  {money(car.pricePence)} - {car.mileageMiles} miles
                </Copy>
              </View>
            ))}
            {stock && stock.totalPages > 1 && (
              <>
                <Button
                  disabled={busy || stock.page <= 1}
                  variant="secondary"
                  onPress={() => void run(() => loadStock(stock.page - 1))}
                >
                  Previous stock page
                </Button>
                <Button
                  disabled={busy || stock.page >= stock.totalPages}
                  variant="secondary"
                  onPress={() => void run(() => loadStock(stock.page + 1))}
                >
                  Next stock page
                </Button>
              </>
            )}
          </Panel>
          <Panel>
            <Copy kind="heading">Customer reviews</Copy>
            {profile.ratingDistribution.map((row) => (
              <Copy key={row.rating}>
                {row.rating} stars - {row.count}
              </Copy>
            ))}
          </Panel>
          {!session ? (
            <Link href="/login">Sign in to write a review</Link>
          ) : (
            !role && (
              <Panel>
                <Copy kind="heading">Write or update review</Copy>
                <Copy>Rating {rating} / 5</Copy>
                <View style={rnStyle({ flexDirection: 'row', flexWrap: 'wrap', gap: 6 })}>
                  {[1, 2, 3, 4, 5].map((value) => (
                    <Button
                      variant={rating === value ? 'primary' : 'secondary'}
                      key={value}
                      onPress={() => setRating(value)}
                    >
                      {String(value)}
                    </Button>
                  ))}
                </View>
                <Input
                  accessibilityLabel="Review title"
                  placeholder="Title"
                  value={title}
                  onChangeText={setTitle}
                />
                <Input
                  accessibilityLabel="Review comment"
                  placeholder="Review"
                  multiline
                  value={comment}
                  onChangeText={setComment}
                />
                <Button
                  disabled={busy}
                  onPress={() =>
                    void run(async () => {
                      checked(
                        await apiClient.PUT('/api/v1/dealers/{id}/reviews/me', {
                          params,
                          body: { rating, title: title || null, comment: comment || null },
                        }),
                      );
                      setTitle('');
                      setComment('');
                      setRating(5);
                      await refresh();
                    })
                  }
                >
                  Save review
                </Button>
              </Panel>
            )
          )}
          {reviews?.items.map((review) => (
            <Panel key={review.id}>
              <Copy kind="heading">
                {review.reviewerName} - {review.rating} / 5
              </Copy>
              <Copy kind="muted">{new Date(review.createdAt).toLocaleDateString('en-GB')}</Copy>
              {review.title && <Copy>{review.title}</Copy>}
              {review.comment && <Copy>{review.comment}</Copy>}
              {review.reply && (
                <>
                  <Copy kind="heading">Dealer response</Copy>
                  <Copy>{review.reply}</Copy>
                </>
              )}
              {session &&
                (review.mine ? (
                  <>
                    <Button
                      variant="secondary"
                      onPress={() => {
                        setRating(review.rating);
                        setTitle(review.title ?? '');
                        setComment(review.comment ?? '');
                      }}
                    >
                      Edit in review form
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onPress={() =>
                        void run(async () => {
                          checked(
                            await apiClient.DELETE('/api/v1/dealers/{id}/reviews/{reviewId}', {
                              params: { path: { id, reviewId: review.id } },
                            }),
                          );
                          await refresh();
                        })
                      }
                    >
                      Delete review
                    </Button>
                  </>
                ) : (
                  <>
                    {!role && (
                      <Button
                        variant={review.helpful ? 'primary' : 'secondary'}
                        disabled={busy}
                        onPress={() =>
                          void run(async () => {
                            checked(
                              await apiClient.PUT(
                                '/api/v1/dealers/{id}/reviews/{reviewId}/helpful',
                                {
                                  params: { path: { id, reviewId: review.id } },
                                  body: { helpful: !review.helpful },
                                },
                              ),
                            );
                            await loadReviews(reviews.page);
                          })
                        }
                      >
                        {'Helpful (' + review.helpfulCount + ')'}
                      </Button>
                    )}
                    <ReportButton entityType="REVIEW" entityId={review.id} label="Report review" />
                  </>
                ))}
              {(role === 'OWNER' || role === 'MANAGER') && (
                <>
                  <Input
                    accessibilityLabel="Dealer response"
                    placeholder="Dealer response"
                    multiline
                    value={reply[review.id] ?? review.reply ?? ''}
                    onChangeText={(value) => setReply({ ...reply, [review.id]: value })}
                  />
                  <Button
                    disabled={busy}
                    onPress={() =>
                      void run(async () => {
                        checked(
                          await apiClient.PUT('/api/v1/dealers/{id}/reviews/{reviewId}/reply', {
                            params: { path: { id, reviewId: review.id } },
                            body: {
                              reply: (reply[review.id] ?? review.reply ?? '').trim() || null,
                            },
                          }),
                        );
                        await loadReviews(reviews.page);
                      })
                    }
                  >
                    Save response
                  </Button>
                </>
              )}
            </Panel>
          ))}
          {reviews && reviews.total > 20 && (
            <>
              <Button
                disabled={busy || reviews.page <= 1}
                variant="secondary"
                onPress={() => void run(() => loadReviews(reviews.page - 1))}
              >
                Previous reviews
              </Button>
              <Button
                disabled={busy || reviews.page * 20 >= reviews.total}
                variant="secondary"
                onPress={() => void run(() => loadReviews(reviews.page + 1))}
              >
                Next reviews
              </Button>
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}
