'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { listingDimensions } from '@vehicles-marketplace/analytics-types';
import { recommendationParams, trackRecommendation } from '@vehicles-marketplace/api-client';
import { Button, Card } from '@vehicles-marketplace/ui-web';
import { money } from '@vehicles-marketplace/utils';
import {
  HomeRecommendationsSchema,
  type HomeRecommendations,
} from '@vehicles-marketplace/validation';
import { track } from '../_lib/analytics';
import { apiClient } from '../_lib/api-client';
import { useSession } from '../_lib/auth-client';

export function RecommendedCars() {
  const { data, isPending } = useSession();
  if (isPending) return null;
  return <Carousel key={data?.user.id ?? 'guest'} />;
}

function Carousel() {
  const [result, setResult] = useState<HomeRecommendations>();
  const rail = useRef<HTMLUListElement>(null);
  const [navigation, setNavigation] = useState({ previous: false, next: false });

  useEffect(() => {
    const controller = new AbortController();
    void apiClient
      .GET('/api/v1/recommendations/home', { signal: controller.signal, cache: 'no-store' })
      .then(({ data }) => {
        if (!controller.signal.aborted) setResult(HomeRecommendationsSchema.safeParse(data).data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const list = rail.current;
    if (!list || !result) return;
    const items = new Map(result.items.map((item) => [item.listingId, item]));
    const seen = new Set<string>();
    const updateNavigation = () =>
      setNavigation({
        previous: list.scrollLeft > 1,
        next: list.scrollLeft + list.clientWidth < list.scrollWidth - 1,
      });
    updateNavigation();
    list.addEventListener('scroll', updateNavigation, { passive: true });
    const resize = new ResizeObserver(updateNavigation);
    resize.observe(list);
    const observer = new IntersectionObserver(
      (entries) => {
        if (document.visibilityState !== 'visible') return;
        for (const { target, intersectionRatio } of entries) {
          const id = target.getAttribute('data-listing-id');
          const item = id && items.get(id);
          if (!id || !item || intersectionRatio < 0.5 || seen.has(id)) continue;
          seen.add(id);
          trackRecommendation(
            track,
            'RECOMMENDATION_IMPRESSION',
            result.recommendations[id],
            listingDimensions(item),
          );
        }
      },
      { threshold: 0.5 },
    );
    const observe = () => {
      observer.disconnect();
      if (document.visibilityState === 'visible')
        for (const card of list.children)
          if (!seen.has(card.getAttribute('data-listing-id') ?? '')) observer.observe(card);
    };
    observe();
    document.addEventListener('visibilitychange', observe);
    return () => {
      observer.disconnect();
      resize.disconnect();
      list.removeEventListener('scroll', updateNavigation);
      document.removeEventListener('visibilitychange', observe);
    };
  }, [result]);

  function scroll(direction: number) {
    const list = rail.current;
    list?.scrollBy({ left: direction * list.clientWidth, behavior: 'smooth' });
  }

  if (!result?.items.length) return null;
  return (
    <section aria-labelledby="recommendations-heading" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="recommendations-heading" className="text-2xl font-semibold">
          Recommended for you
        </h2>
        <div className="flex gap-2">
          <Button variant="secondary" disabled={!navigation.previous} onClick={() => scroll(-1)}>
            Previous
          </Button>
          <Button variant="secondary" disabled={!navigation.next} onClick={() => scroll(1)}>
            Next
          </Button>
        </div>
      </div>
      <ul ref={rail} className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-3">
        {result.items.map((car) => {
          const context = result.recommendations[car.listingId];
          return (
            <li
              key={car.listingId}
              data-listing-id={car.listingId}
              className="w-64 shrink-0 snap-start"
            >
              <Card className="h-full overflow-hidden">
                <Link
                  href={{
                    pathname: `/listings/${encodeURIComponent(car.listingId)}`,
                    query: recommendationParams(context),
                  }}
                  className="block h-full rounded-xl focus-visible:outline-offset-[-3px]"
                  onClick={() =>
                    trackRecommendation(
                      track,
                      'RECOMMENDATION_CLICK',
                      context,
                      listingDimensions(car),
                    )
                  }
                >
                  {car.thumbnailUrl ? (
                    <img
                      src={car.thumbnailUrl}
                      alt=""
                      loading="lazy"
                      className="aspect-[4/3] w-full object-cover"
                    />
                  ) : (
                    <div className="aspect-[4/3] bg-surfaceRaised" />
                  )}
                  <div className="space-y-1 p-4">
                    <h3 className="font-semibold">
                      {car.makeName} {car.modelName}
                    </h3>
                    <p className="text-sm text-textMuted">{car.derivativeName}</p>
                    <p className="text-sm">
                      {money(car.pricePence)} · {car.mileageMiles.toLocaleString('en-GB')} miles
                    </p>
                  </div>
                </Link>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
