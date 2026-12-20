'use client';

import { useEffect, useState } from 'react';
import { Button } from '@vehicles-marketplace/ui-web';
import { money } from '@vehicles-marketplace/utils';
import {
  confirmPremiumAvailability,
  openDealerPortal,
  startDealerCheckout,
  startPromotionCheckout,
  useDealerBilling,
  usePromotionPackages,
  usePurchases,
  useWizardAction,
} from '@vehicles-marketplace/advert-wizard';
import { apiClient } from '../_lib/api-client';
import { Alert } from './advert-wizard/shared';

export function PackageChoice({
  selection,
  onSelect,
  busy,
  mode,
}: {
  selection: string;
  onSelect: (id: string) => void;
  busy: boolean;
  mode: 'package' | 'promotion';
}) {
  const packages = usePromotionPackages(apiClient);
  const selected = packages.data?.find((product) => product.id === selection);
  const paidAdvert = selected && selected.type !== 'BOOST';
  const products = packages.data?.filter((product) =>
    mode === 'package' ? product.type !== 'BOOST' : product.type === 'BOOST',
  );
  if (mode === 'promotion' && paidAdvert)
    return (
      <p className="text-sm text-textMuted">
        {selected.name} is selected. You can also buy a boost from your advert dashboard after
        publication.
      </p>
    );
  const freeSelected = !selected || (mode === 'package' && selected.type === 'BOOST');
  return (
    <section className="space-y-3 rounded-lg border border-border p-4">
      <h2 className="font-semibold">
        {mode === 'package' ? 'Choose your advert package' : 'Optional boost'}
      </h2>
      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          disabled={busy}
          aria-pressed={freeSelected}
          onClick={() => onSelect('')}
          className={`rounded-lg border p-3 text-left ${freeSelected ? 'border-primary' : 'border-border'}`}
        >
          <span className="font-semibold">
            {mode === 'package' ? 'Free · £0' : 'No boost · £0'}
          </span>
          <p className="text-sm text-textMuted">Full advert with standard search visibility.</p>
        </button>
        {products?.map((product) => (
          <button
            key={product.id}
            type="button"
            disabled={busy}
            aria-pressed={selection === product.id}
            onClick={() => onSelect(product.id)}
            className={`rounded-lg border p-3 text-left ${selection === product.id ? 'border-primary' : 'border-border'}`}
          >
            <span className="font-semibold">
              {product.name} · {money(product.pricePence)}
            </span>
            <p className="text-sm text-textMuted">{product.description}</p>
          </button>
        ))}
      </div>
      <Alert>{packages.error}</Alert>
      {packages.error && (
        <Button variant="secondary" onClick={packages.reload}>
          Retry packages
        </Button>
      )}
      <p className="text-sm text-textMuted">
        Promotions begin when Stripe confirms your payment. Prices include applicable tax.
      </p>
    </section>
  );
}

export function CheckoutSummary({ selection }: { selection: string }) {
  const packages = usePromotionPackages(apiClient);
  const product = packages.data?.find((item) => item.id === selection);
  return (
    <section className="space-y-2 rounded-lg border border-border p-4">
      <h2 className="font-semibold">Order summary</h2>
      {!selection ? (
        <p>Free advert · £0</p>
      ) : product ? (
        <>
          <p>
            {product.name} · {money(product.pricePence)}
          </p>
          <p className="text-sm text-textMuted">
            {product.description} Your advert will be published first. Stripe Checkout confirms
            payment and activates your promotion.
          </p>
        </>
      ) : (
        <p className="text-sm text-textMuted">
          {packages.error ||
            (packages.data
              ? 'Selected package is unavailable. Return to Package or Promotion to choose another.'
              : 'Loading selected package…')}
        </p>
      )}
    </section>
  );
}

export function PurchaseHistory({
  listingId,
  dealerId,
  canManage = false,
  live = false,
}: {
  listingId?: string;
  dealerId?: string;
  canManage?: boolean;
  live?: boolean;
}) {
  const history = usePurchases(apiClient, listingId, dealerId);
  const packages = usePromotionPackages(apiClient);
  const action = useWizardAction();
  const [selection, setSelection] = useState('');
  const pending = history.data?.some((purchase) => purchase.status === 'PENDING');
  const premium = history.data?.some(
    (purchase) => purchase.packageType === 'PREMIUM' && purchase.status === 'COMPLETED',
  );
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(history.reload, 5000);
    return () => clearInterval(timer);
  }, [pending, history.reload]);
  return (
    <section className="space-y-4 rounded-xl border border-border p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          {listingId ? 'Promotions and payments' : 'Payments and invoices'}
        </h2>
        <Button variant="secondary" size="sm" onClick={history.reload}>
          Refresh
        </Button>
      </div>
      {listingId && canManage && live && (
        <>
          <label className="block space-y-1">
            <span>Choose a promotion</span>
            <select
              className="block w-full rounded-md border border-border bg-background p-2"
              value={selection}
              onChange={(event) => setSelection(event.target.value)}
              disabled={action.busy}
            >
              <option value="">Select a package</option>
              {packages.data
                ?.filter((product) => !premium || product.type !== 'PREMIUM')
                .map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name} · {money(product.pricePence)}
                  </option>
                ))}
            </select>
          </label>
          <Button
            disabled={!selection}
            loading={action.busy}
            onClick={() =>
              void action.run(async () => {
                const checkout = await startPromotionCheckout(apiClient, listingId, selection);
                window.location.assign(checkout.url);
              })
            }
          >
            Continue to Stripe Checkout
          </Button>
          {premium && (
            <Button
              variant="secondary"
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  await confirmPremiumAvailability(apiClient, listingId);
                  history.reload();
                })
              }
            >
              Confirm vehicle still available
            </Button>
          )}
          <Alert>{packages.error}</Alert>
        </>
      )}
      <Alert>{action.error || history.error}</Alert>
      {pending && (
        <p className="text-sm text-textMuted">
          Awaiting Stripe payment confirmation. You can resume an open checkout by choosing the same
          package.
        </p>
      )}
      {!history.data && !history.error && <p>Loading payments…</p>}
      {history.data?.length === 0 && <p className="text-textMuted">No purchases yet.</p>}
      {history.data?.map((purchase) => (
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3"
          key={purchase.id}
        >
          <div>
            <p className="font-medium">
              {purchase.packageName} · {money(purchase.amountPence)}
            </p>
            <p className="text-sm text-textMuted">
              {purchase.status.toLowerCase()} ·{' '}
              {new Date(purchase.createdAt).toLocaleDateString('en-GB')}
              {purchase.effectUntil &&
                ` · visibility until ${new Date(purchase.effectUntil).toLocaleString('en-GB')}`}
            </p>
          </div>
          {purchase.stripeInvoiceUrl && (
            <a
              className="underline"
              href={purchase.stripeInvoiceUrl}
              target="_blank"
              rel="noreferrer"
            >
              Invoice
            </a>
          )}
        </div>
      ))}
    </section>
  );
}

export function DealerBillingPanel({ id }: { id: string }) {
  const billing = useDealerBilling(apiClient, id);
  const action = useWizardAction();
  const data = billing.data;
  const subscription = data?.subscription;
  const canStart =
    !subscription ||
    ['pending', 'canceled', 'incomplete_expired', 'expired'].includes(subscription.status);
  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-xl border border-border p-4">
        <div className="flex justify-between items-center">
          <h2 className="text-lg font-semibold">Dealer subscription</h2>
          <Button variant="secondary" size="sm" onClick={billing.reload}>
            Refresh
          </Button>
        </div>
        <Alert>{action.error || billing.error}</Alert>
        {data && (
          <>
            <p>
              {subscription
                ? `${data.plans.find((plan) => plan.id === subscription.planId)?.name ?? subscription.planId} · ${subscription.status}`
                : 'No active subscription'}{' '}
              · {data.liveCount} live vehicles
            </p>
            {subscription?.currentPeriodEnd && (
              <p className="text-sm text-textMuted">
                Current period ends{' '}
                {new Date(subscription.currentPeriodEnd).toLocaleDateString('en-GB')}
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              {data.plans.map((plan) => (
                <div key={plan.id} className="space-y-3 rounded-lg border border-border p-4">
                  <h3 className="font-semibold">{plan.name}</h3>
                  <p>{money(plan.pricePence)} + applicable VAT / month</p>
                  <p>
                    {plan.listingLimit === null
                      ? 'Unlimited live vehicles'
                      : `Up to ${plan.listingLimit} live vehicles`}
                  </p>
                  {data.canManage && canStart && (
                    <Button
                      disabled={
                        action.busy ||
                        (subscription?.status === 'pending' && subscription.planId !== plan.id)
                      }
                      onClick={() =>
                        void action.run(async () => {
                          window.location.assign(
                            (await startDealerCheckout(apiClient, id, plan.id)).url,
                          );
                        })
                      }
                    >
                      {subscription?.status === 'pending' ? 'Resume checkout' : 'Subscribe'}
                    </Button>
                  )}
                </div>
              ))}
            </div>
            {data.canManage && data.canOpenPortal && (
              <Button
                variant="secondary"
                disabled={action.busy}
                onClick={() =>
                  void action.run(async () => {
                    window.location.assign((await openDealerPortal(apiClient, id)).url);
                  })
                }
              >
                Manage billing, invoices and subscription
              </Button>
            )}
          </>
        )}
      </section>
      {data?.canManage && <PurchaseHistory dealerId={id} />}
    </div>
  );
}
