'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge, Button, Card, Input } from '@vehicles-marketplace/ui-web';
import { money } from '@vehicles-marketplace/utils';
import { checked, errorMessage } from '@vehicles-marketplace/advert-wizard';
import {
  DealerProfileSchema,
  DealerReviewPageSchema,
  DealerMembershipSchema,
  SearchResponseSchema,
  type DealerReview,
} from '@vehicles-marketplace/validation';
import type { z } from 'zod';
import { apiClient } from '../_lib/api-client';
import { useSession } from '../_lib/auth-client';
import { ReportButton } from './moderation-actions';

const fieldClass = 'w-full rounded-md border border-border bg-surface px-3 py-2';

export function DealerProfilePage({ id }: { id: string }) {
  const { data: session } = useSession();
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
      const data = DealerReviewPageSchema.parse(
        checked(
          await apiClient.GET('/api/v1/dealers/{id}/reviews', {
            params: { path: { id }, query: { page } },
          }),
        ),
      );
      setReviews(data);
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
    if (!session) return;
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
  }, [session, id]);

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
  function edit(review: DealerReview) {
    setRating(review.rating);
    setTitle(review.title ?? '');
    setComment(review.comment ?? '');
    document.getElementById('write-review')?.scrollIntoView({ behavior: 'smooth' });
  }
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <Link className="underline" href="/search">
        Browse vehicles
      </Link>
      {error && (
        <p className="text-error" role="alert">
          {error}
        </p>
      )}
      {!profile ? (
        !error && <p>Loading dealer...</p>
      ) : (
        <>
          <Card className="p-6 space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              {profile.logoUrl && (
                <img
                  src={profile.logoUrl}
                  alt={profile.businessName + ' logo'}
                  className="h-20 w-20 rounded-lg object-contain"
                />
              )}
              <div className="space-y-2">
                <h1 className="text-3xl font-semibold">{profile.businessName}</h1>
                {profile.verifiedAt && <Badge variant="success">Companies House verified</Badge>}
                <p className="text-lg">
                  {profile.rating === null
                    ? 'No reviews yet'
                    : profile.rating.toFixed(1) + ' / 5 - ' + profile.reviewCount + ' reviews'}
                </p>
              </div>
            </div>
            {profile.description && <p className="whitespace-pre-wrap">{profile.description}</p>}
            {role && (
              <Link className="underline" href={'/dealers/' + id + '/manage'}>
                Manage dealership
              </Link>
            )}
          </Card>
          <section className="space-y-3">
            <h2 className="text-2xl font-semibold">Stock ({stock?.total ?? 0})</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {stock?.items.map((item) => (
                <Link key={item.listingId} href={'/listings/' + item.listingId}>
                  <Card className="overflow-hidden h-full">
                    {item.thumbnailUrl && (
                      <img
                        className="aspect-[4/3] w-full object-cover"
                        src={item.thumbnailUrl}
                        alt={item.title ?? item.derivativeName}
                      />
                    )}
                    <div className="p-4 space-y-1">
                      <strong>{item.title || item.makeName + ' ' + item.derivativeName}</strong>
                      <p>{money(item.pricePence)}</p>
                      <p>
                        {item.mileageMiles.toLocaleString()} miles - {item.fuel}
                      </p>
                    </div>
                  </Card>
                </Link>
              ))}
            </div>
            {stock?.total === 0 && <p>No vehicles currently available.</p>}
            {stock && stock.totalPages > 1 && (
              <div className="flex items-center gap-3">
                <Button
                  variant="secondary"
                  disabled={stock.page <= 1 || busy}
                  onClick={() => void run(() => loadStock(stock.page - 1))}
                >
                  Previous
                </Button>
                <span>Page {stock.page}</span>
                <Button
                  variant="secondary"
                  disabled={stock.page >= stock.totalPages || busy}
                  onClick={() => void run(() => loadStock(stock.page + 1))}
                >
                  Next
                </Button>
              </div>
            )}
          </section>
          <section className="space-y-4">
            <h2 className="text-2xl font-semibold">Customer reviews</h2>
            <Card className="p-4 space-y-2">
              {profile.ratingDistribution.map(({ rating, count }) => (
                <div className="grid grid-cols-[3rem_1fr_2rem] items-center gap-3" key={rating}>
                  <span>{rating} stars</span>
                  <progress
                    className="w-full"
                    value={count}
                    max={Math.max(profile.reviewCount, 1)}
                    aria-label={rating + ' star reviews'}
                  />
                  <span>{count}</span>
                </div>
              ))}
            </Card>
            {session && !role && (
              <Card className="p-4 space-y-3" id="write-review">
                <h3 className="text-lg font-semibold">Write or update your review</h3>
                <form
                  className="space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault();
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
                    });
                  }}
                >
                  <label className="grid gap-1">
                    Rating
                    <select
                      className={fieldClass}
                      value={rating}
                      onChange={(event) => setRating(Number(event.target.value))}
                    >
                      {[5, 4, 3, 2, 1].map((value) => (
                        <option key={value} value={value}>
                          {value} / 5
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1">
                    Title
                    <Input
                      value={title}
                      maxLength={120}
                      onChange={(event) => setTitle(event.target.value)}
                    />
                  </label>
                  <label className="grid gap-1">
                    Review
                    <textarea
                      className={fieldClass}
                      rows={4}
                      maxLength={4000}
                      value={comment}
                      onChange={(event) => setComment(event.target.value)}
                    />
                  </label>
                  <Button type="submit" loading={busy}>
                    Save review
                  </Button>
                </form>
              </Card>
            )}
            {!session && (
              <Link className="underline" href="/login">
                Sign in to write a review
              </Link>
            )}
            {reviews?.items.map((review) => (
              <Card className="p-5 space-y-3" key={review.id}>
                <div className="flex flex-wrap justify-between gap-2">
                  <strong>
                    {review.reviewerName} - {review.rating} / 5
                  </strong>
                  <time className="text-sm text-textMuted">
                    {new Date(review.createdAt).toLocaleDateString('en-GB')}
                  </time>
                </div>
                {review.title && <h3 className="font-semibold">{review.title}</h3>}
                {review.comment && <p className="whitespace-pre-wrap">{review.comment}</p>}
                {review.reply && (
                  <div className="rounded-md bg-surface p-3">
                    <strong>Response from {profile.businessName}</strong>
                    <p className="whitespace-pre-wrap">{review.reply}</p>
                  </div>
                )}
                {session && (
                  <div className="flex flex-wrap gap-2">
                    {review.mine ? (
                      <>
                        <Button variant="secondary" onClick={() => edit(review)}>
                          Edit
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() =>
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
                          Delete
                        </Button>
                      </>
                    ) : (
                      <>
                        {!role && (
                          <Button
                            variant={review.helpful ? 'primary' : 'secondary'}
                            disabled={busy}
                            onClick={() =>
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
                            Helpful ({review.helpfulCount})
                          </Button>
                        )}
                        <ReportButton
                          entityType="REVIEW"
                          entityId={review.id}
                          label="Report review"
                        />
                      </>
                    )}
                  </div>
                )}
                {(role === 'OWNER' || role === 'MANAGER') && (
                  <form
                    className="space-y-2"
                    onSubmit={(event) => {
                      event.preventDefault();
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
                      });
                    }}
                  >
                    <label className="grid gap-1">
                      Dealer response
                      <textarea
                        className={fieldClass}
                        value={reply[review.id] ?? review.reply ?? ''}
                        onChange={(event) =>
                          setReply({ ...reply, [review.id]: event.target.value })
                        }
                        maxLength={4000}
                      />
                    </label>
                    <Button loading={busy} type="submit">
                      Save response
                    </Button>
                  </form>
                )}
              </Card>
            ))}
            {reviews && reviews.total > 20 && (
              <div className="flex items-center gap-3">
                <Button
                  variant="secondary"
                  disabled={reviews.page <= 1 || busy}
                  onClick={() => void run(() => loadReviews(reviews.page - 1))}
                >
                  Previous
                </Button>
                <span>Page {reviews.page}</span>
                <Button
                  variant="secondary"
                  disabled={reviews.page * 20 >= reviews.total || busy}
                  onClick={() => void run(() => loadReviews(reviews.page + 1))}
                >
                  Next
                </Button>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
