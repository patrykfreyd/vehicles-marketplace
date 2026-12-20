import { useCallback, useState } from 'react';
import {
  CheckoutSchema,
  DealerBillingSchema,
  PromotionPackageSchema,
  PurchaseSchema,
} from '@vehicles-marketplace/validation';
import { checked, type WizardApi } from './api';
import { useWizardResource, type DraftStorage } from './hooks';

export function useDraftPromotion(storage: DraftStorage, listingId: string) {
  const key = `advert-draft:${listingId}:package`;
  const saved = useWizardResource(
    useCallback(async () => (await storage.read(key)) ?? '', [storage, key]),
  );
  const [current, setCurrent] = useState<string>();
  const selection = current ?? saved.data ?? '';
  return {
    selection,
    select: setCurrent,
    ready: saved.data !== undefined || Boolean(saved.error),
    save: () => Promise.resolve(storage.write(key, selection)),
  };
}

export function usePromotionPackages(api: WizardApi) {
  return useWizardResource(
    useCallback(
      async (signal) =>
        PromotionPackageSchema.array().parse(
          checked(await api.GET('/api/v1/promotion-packages', { signal })),
        ),
      [api],
    ),
  );
}

export function usePurchases(
  api: WizardApi,
  listingId?: string,
  dealerId?: string,
  enabled = true,
) {
  return useWizardResource(
    useCallback(
      async (signal) =>
        PurchaseSchema.array().parse(
          checked(
            await api.GET('/api/v1/purchases', {
              params: { query: { listingId, dealerId } },
              signal,
            }),
          ),
        ),
      [api, listingId, dealerId],
    ),
    enabled,
  );
}

export async function startPromotionCheckout(api: WizardApi, listingId: string, packageId: string) {
  return CheckoutSchema.parse(
    checked(await api.POST('/api/v1/purchases', { body: { listingId, packageId } })),
  );
}

export async function confirmPremiumAvailability(api: WizardApi, id: string) {
  return PurchaseSchema.parse(
    checked(
      await api.POST('/api/v1/listings/{id}/confirm-availability', { params: { path: { id } } }),
    ),
  );
}

export function useDealerBilling(api: WizardApi, id: string) {
  return useWizardResource(
    useCallback(
      async (signal) =>
        DealerBillingSchema.parse(
          checked(
            await api.GET('/api/v1/dealers/{id}/billing', { params: { path: { id } }, signal }),
          ),
        ),
      [api, id],
    ),
  );
}

export async function startDealerCheckout(api: WizardApi, id: string, planId: string) {
  return CheckoutSchema.parse(
    checked(
      await api.POST('/api/v1/dealers/{id}/billing/checkout', {
        params: { path: { id } },
        body: { planId },
      }),
    ),
  );
}

export async function openDealerPortal(api: WizardApi, id: string) {
  return CheckoutSchema.parse(
    checked(await api.POST('/api/v1/dealers/{id}/billing/portal', { params: { path: { id } } })),
  );
}
