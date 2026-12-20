'use client';

import { useCallback } from 'react';
import { Button } from '@vehicles-marketplace/ui-web';
import { checked, useWizardAction, useWizardResource } from '@vehicles-marketplace/advert-wizard';
import { money } from '@vehicles-marketplace/utils';
import { PurchaseSchema } from '@vehicles-marketplace/validation';
import { apiClient } from '../../_lib/api-client';

export default function PaymentsAdmin() {
  const purchases = useWizardResource(
    useCallback(
      async (signal) =>
        PurchaseSchema.array().parse(
          checked(await apiClient.GET('/api/v1/admin/purchases', { signal })),
        ),
      [],
    ),
  );
  const action = useWizardAction();
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Promotion payments</h1>
        <Button variant="secondary" onClick={purchases.reload}>
          Refresh
        </Button>
      </div>
      {(purchases.error || action.error) && (
        <p role="alert" className="text-error">
          {purchases.error || action.error}
        </p>
      )}
      {purchases.data?.length === 0 && <p>No purchases yet.</p>}
      <div className="space-y-3">
        {purchases.data?.map((purchase) => (
          <article
            className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4"
            key={purchase.id}
          >
            <div>
              <h2 className="font-semibold">
                {purchase.packageName} · {money(purchase.amountPence)}
              </h2>
              <p className="text-sm text-textMuted">
                {purchase.id} · {purchase.status} ·{' '}
                {new Date(purchase.createdAt).toLocaleString('en-GB')}
              </p>
              {purchase.listingId && (
                <a className="underline" href={`/listings/${purchase.listingId}`}>
                  Listing
                </a>
              )}
            </div>
            <div className="flex gap-3">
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
              {purchase.status === 'COMPLETED' && (
                <Button
                  variant="secondary"
                  disabled={action.busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Refund ${money(purchase.amountPence)} and reverse this promotion?`,
                      )
                    )
                      void action.run(async () => {
                        checked(
                          await apiClient.POST('/api/v1/admin/purchases/{id}/refund', {
                            params: { path: { id: purchase.id } },
                          }),
                        );
                        purchases.reload();
                      });
                  }}
                >
                  Refund
                </Button>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
