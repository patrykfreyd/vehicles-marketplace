'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { MarketPricesSchema } from '@vehicles-marketplace/catalogue-types';
import {
  SearchResponseSchema,
  type SearchRequest,
  type SearchResponse,
} from '@vehicles-marketplace/validation';
import { Button, Card, SpecRows } from '@vehicles-marketplace/ui-web';
import { money } from '@vehicles-marketplace/utils';
import type { z } from 'zod';
import { apiClient } from '../../_lib/api-client';

export function ResearchInventory({
  filters,
  derivativeId,
}: {
  filters: SearchRequest;
  derivativeId?: string;
}) {
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<SearchResponse | null>();
  const [prices, setPrices] = useState<z.infer<typeof MarketPricesSchema> | null>();

  useEffect(() => {
    const controller = new AbortController();
    void apiClient
      .POST('/api/v1/search', {
        body: { ...filters, page },
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (!controller.signal.aborted) setResults(SearchResponseSchema.parse(data));
      })
      .catch(() => {
        if (!controller.signal.aborted) setResults(null);
      });
    return () => controller.abort();
  }, [filters, page]);

  useEffect(() => {
    if (!derivativeId) return;
    const controller = new AbortController();
    void apiClient
      .GET('/api/v1/research/market-prices/{id}', {
        params: { path: { id: derivativeId } },
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (!controller.signal.aborted) setPrices(MarketPricesSchema.parse(data));
      })
      .catch(() => {
        if (!controller.signal.aborted) setPrices(null);
      });
    return () => controller.abort();
  }, [derivativeId]);

  function move(next: number) {
    setResults(undefined);
    setPage(next);
  }

  return (
    <>
      {derivativeId && (
        <section className="space-y-3 rounded-xl border border-border p-5">
          <h2 className="text-xl font-semibold">Market Prices</h2>
          {prices?.count ? (
            <>
              <p>
                Asking prices across {prices.count} current{' '}
                {prices.count === 1 ? 'listing' : 'listings'}.
              </p>
              <SpecRows
                rows={[
                  ['Lowest', money(prices.minPence!, 'exact')],
                  ['Median', money(prices.medianPence!, 'exact')],
                  ['Highest', money(prices.maxPence!, 'exact')],
                ]}
              />
            </>
          ) : (
            <p role="status">
              {prices === null
                ? 'Market prices are temporarily unavailable.'
                : prices
                  ? 'There are no current asking prices.'
                  : 'Loading asking prices…'}
            </p>
          )}
        </section>
      )}
      <section className="space-y-3 rounded-xl border border-border p-5">
        <h2 className="text-xl font-semibold">Cars for Sale</h2>
        {results?.items.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {results.items.map((item) => (
              <li key={item.listingId}>
                <Card className="space-y-1 p-4">
                  <Link href={`/listings/${item.listingId}`} className="font-semibold underline">
                    {item.title ?? `${item.makeName} ${item.derivativeName}`}
                  </Link>
                  <p>
                    {money(item.pricePence)} · {item.mileageMiles.toLocaleString('en-GB')} miles
                  </p>
                  {item.status === 'RESERVED' && <p className="text-sm text-textMuted">Reserved</p>}
                </Card>
              </li>
            ))}
          </ul>
        ) : (
          <p role="status">
            {results === null
              ? 'Listings are temporarily unavailable.'
              : results
                ? 'There are no matching listings.'
                : 'Loading listings…'}
          </p>
        )}
        {results && (results.totalPages > 1 || page > 1) && (
          <nav className="flex flex-wrap items-center gap-3" aria-label="Cars for sale pages">
            <Button
              type="button"
              variant="secondary"
              disabled={page <= 1}
              onClick={() => move(page - 1)}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={page >= results.totalPages}
              onClick={() => move(page + 1)}
            >
              Next
            </Button>
          </nav>
        )}
      </section>
    </>
  );
}
