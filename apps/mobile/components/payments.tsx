import { useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { Button } from '@vehicles-marketplace/ui-mobile';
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
import { apiClient } from '../lib/api-client';
import { Alert, Copy, Panel } from './advert-wizard/shared';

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
      <Copy kind="muted">
        {selected.name} is selected. You can also buy a boost from your advert dashboard after
        publication.
      </Copy>
    );
  const freeSelected = !selected || (mode === 'package' && selected.type === 'BOOST');
  return (
    <Panel>
      <Copy kind="heading">
        {mode === 'package' ? 'Choose your advert package' : 'Optional boost'}
      </Copy>
      <Button
        disabled={busy}
        variant={freeSelected ? 'primary' : 'secondary'}
        accessibilityState={{ selected: freeSelected }}
        onPress={() => onSelect('')}
      >
        {mode === 'package' ? 'Free · £0' : 'No boost · £0'}
      </Button>
      <Copy kind="muted">Full advert with standard search visibility.</Copy>
      {products?.map((product) => (
        <Panel key={product.id}>
          <Button
            disabled={busy}
            variant={selection === product.id ? 'primary' : 'secondary'}
            accessibilityState={{ selected: selection === product.id }}
            onPress={() => onSelect(product.id)}
          >
            {`${product.name} · ${money(product.pricePence)}`}
          </Button>
          <Copy kind="muted">{product.description}</Copy>
        </Panel>
      ))}
      <Alert>{packages.error}</Alert>
      {packages.error && (
        <Button variant="secondary" onPress={packages.reload}>
          Retry packages
        </Button>
      )}
      <Copy kind="muted">
        Prices include applicable tax. Promotions begin when Stripe confirms payment.
      </Copy>
    </Panel>
  );
}

export function CheckoutSummary({ selection }: { selection: string }) {
  const packages = usePromotionPackages(apiClient);
  const product = packages.data?.find((item) => item.id === selection);
  return (
    <Panel>
      <Copy kind="heading">Order summary</Copy>
      {!selection ? (
        <Copy>Free advert · £0</Copy>
      ) : product ? (
        <>
          <Copy>
            {product.name} · {money(product.pricePence)}
          </Copy>
          <Copy kind="muted">
            {product.description} Your advert will be published first. Stripe Checkout confirms
            payment and activates your promotion.
          </Copy>
        </>
      ) : (
        <Copy kind="muted">
          {packages.error ||
            (packages.data
              ? 'Selected package is unavailable. Return to Package or Promotion to choose another.'
              : 'Loading selected package…')}
        </Copy>
      )}
    </Panel>
  );
}

function useRefreshOnReturn(reload: () => void) {
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') reload();
    });
    return () => listener.remove();
  }, [reload]);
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
  const reload = history.reload;
  useRefreshOnReturn(reload);
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, [pending, reload]);
  return (
    <Panel>
      <Copy kind="heading">{listingId ? 'Promotions and payments' : 'Payments and invoices'}</Copy>
      <Button variant="secondary" onPress={reload}>
        Refresh payments
      </Button>
      {listingId && canManage && live && (
        <>
          {packages.data
            ?.filter((product) => !premium || product.type !== 'PREMIUM')
            .map((product) => (
              <Button
                key={product.id}
                disabled={action.busy}
                variant={selection === product.id ? 'primary' : 'secondary'}
                accessibilityState={{ selected: selection === product.id }}
                onPress={() => setSelection(product.id)}
              >
                {`${product.name} · ${money(product.pricePence)}`}
              </Button>
            ))}
          <Button
            disabled={!selection}
            loading={action.busy}
            onPress={() =>
              void action.run(async () => {
                await Linking.openURL(
                  (await startPromotionCheckout(apiClient, listingId, selection)).url,
                );
                reload();
              })
            }
          >
            Continue to Stripe Checkout
          </Button>
          {premium && (
            <Button
              variant="secondary"
              disabled={action.busy}
              onPress={() =>
                void action.run(async () => {
                  await confirmPremiumAvailability(apiClient, listingId);
                  reload();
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
        <Copy kind="muted">
          Awaiting Stripe confirmation. Choose the same package to resume an open checkout.
        </Copy>
      )}
      {!history.data && !history.error && <Copy>Loading payments…</Copy>}
      {history.data?.length === 0 && <Copy>No purchases yet.</Copy>}
      {history.data?.map((purchase) => (
        <Panel key={purchase.id}>
          <Copy kind="heading">
            {purchase.packageName} · {money(purchase.amountPence)}
          </Copy>
          <Copy>
            {purchase.status.toLowerCase()} ·{' '}
            {new Date(purchase.createdAt).toLocaleDateString('en-GB')}
          </Copy>
          {purchase.effectUntil && (
            <Copy kind="muted">
              Visibility until {new Date(purchase.effectUntil).toLocaleString('en-GB')}
            </Copy>
          )}
          {purchase.stripeInvoiceUrl && (
            <Button
              variant="secondary"
              onPress={() =>
                void action.run(async () => {
                  await Linking.openURL(purchase.stripeInvoiceUrl!);
                })
              }
            >
              View invoice
            </Button>
          )}
        </Panel>
      ))}
    </Panel>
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
  useRefreshOnReturn(billing.reload);
  return (
    <>
      <Panel>
        <Copy kind="heading">Dealer subscription</Copy>
        <Button variant="secondary" onPress={billing.reload}>
          Refresh billing
        </Button>
        <Alert>{action.error || billing.error}</Alert>
        {data && (
          <>
            <Copy>
              {subscription
                ? `${data.plans.find((plan) => plan.id === subscription.planId)?.name ?? subscription.planId} · ${subscription.status}`
                : 'No active subscription'}{' '}
              · {data.liveCount} live vehicles
            </Copy>
            {subscription?.currentPeriodEnd && (
              <Copy kind="muted">
                Current period ends{' '}
                {new Date(subscription.currentPeriodEnd).toLocaleDateString('en-GB')}
              </Copy>
            )}
            {data.plans.map((plan) => (
              <Panel key={plan.id}>
                <Copy kind="heading">{plan.name}</Copy>
                <Copy>{money(plan.pricePence)} + applicable VAT / month</Copy>
                <Copy>
                  {plan.listingLimit === null
                    ? 'Unlimited live vehicles'
                    : `Up to ${plan.listingLimit} live vehicles`}
                </Copy>
                {data.canManage && canStart && (
                  <Button
                    disabled={
                      action.busy ||
                      (subscription?.status === 'pending' && subscription.planId !== plan.id)
                    }
                    onPress={() =>
                      void action.run(async () => {
                        await Linking.openURL(
                          (await startDealerCheckout(apiClient, id, plan.id)).url,
                        );
                      })
                    }
                  >
                    {subscription?.status === 'pending' ? 'Resume checkout' : 'Subscribe'}
                  </Button>
                )}
              </Panel>
            ))}
            {data.canManage && data.canOpenPortal && (
              <Button
                variant="secondary"
                disabled={action.busy}
                onPress={() =>
                  void action.run(async () => {
                    await Linking.openURL((await openDealerPortal(apiClient, id)).url);
                  })
                }
              >
                Manage billing, invoices and subscription
              </Button>
            )}
          </>
        )}
      </Panel>
      {data?.canManage && <PurchaseHistory dealerId={id} />}
    </>
  );
}
