'use client';

import Link from 'next/link';
import { useCallback } from 'react';
import { Button, buttonVariants } from '@vehicles-marketplace/ui-web';
import {
  checked,
  usePromotionPackages,
  useWizardResource,
} from '@vehicles-marketplace/advert-wizard';
import { DealerPlanSchema } from '@vehicles-marketplace/validation';
import { money } from '@vehicles-marketplace/utils';
import { apiClient } from '../_lib/api-client';

const card = 'space-y-3 rounded-xl border border-border p-5';

export function PricingCatalogue() {
  const packages = usePromotionPackages(apiClient);
  const dealers = useWizardResource(
    useCallback(
      async (signal) =>
        DealerPlanSchema.array().parse(
          checked(await apiClient.GET('/api/v1/dealer-plans', { signal })),
        ),
      [],
    ),
  );
  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold">Advert packages</h2>
        <p className="text-textMuted">
          List your car for free. Optional promotions increase search visibility. Prices are
          independent of your vehicle’s value.
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          <article className={card}>
            <h3 className="text-lg font-semibold">Free</h3>
            <p className="text-3xl font-semibold">£0</p>
            <p>Full advert, photos, buyer messaging and standard search visibility.</p>
          </article>
          {packages.data
            ?.filter((product) => product.type !== 'BOOST')
            .map((product) => (
              <article className={card} key={product.id}>
                <h3 className="text-lg font-semibold">{product.name}</h3>
                <p className="text-3xl font-semibold">{money(product.pricePence)}</p>
                <p>{product.description}</p>
              </article>
            ))}
        </div>
        <p className="text-sm text-textMuted">One-off prices include applicable tax.</p>
        {packages.error && (
          <div className="space-y-2">
            <p role="alert">Could not load current promotion prices.</p>
            <Button variant="secondary" onClick={packages.reload}>
              Retry
            </Button>
          </div>
        )}
        {!packages.data && !packages.error && <p role="status">Loading paid package prices…</p>}
      </section>
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold">Boost your advert</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {packages.data
            ?.filter((product) => product.type === 'BOOST')
            .map((product) => (
              <article className={card} key={product.id}>
                <h3 className="font-semibold">{product.name}</h3>
                <p className="text-2xl font-semibold">{money(product.pricePence)}</p>
                <p>{product.description}</p>
              </article>
            ))}
        </div>
      </section>
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold">Dealer subscriptions</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {dealers.data?.map((plan) => (
            <article className={card} key={plan.id}>
              <h3 className="text-lg font-semibold">{plan.name}</h3>
              <p>
                <span className="text-3xl font-semibold">{money(plan.pricePence)}</span> / month
              </p>
              <p>
                {plan.listingLimit === null
                  ? 'Unlimited live vehicles'
                  : `Up to ${plan.listingLimit} live vehicles`}
              </p>
              <p className="text-sm text-textMuted">Plus applicable VAT</p>
            </article>
          ))}
        </div>
        {dealers.error && (
          <div className="space-y-2">
            <p role="alert">Could not load current dealer prices.</p>
            <Button variant="secondary" onClick={dealers.reload}>
              Retry
            </Button>
          </div>
        )}
        {!dealers.data && !dealers.error && <p role="status">Loading subscription plans…</p>}
        <Link href="/dealers" className={buttonVariants({ variant: 'secondary' })}>
          Manage your dealership
        </Link>
      </section>
    </div>
  );
}
