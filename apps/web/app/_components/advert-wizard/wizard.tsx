'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  Input,
  VehicleDetail,
  buttonVariants,
} from '@vehicles-marketplace/ui-web';
import {
  ADVERT_STEPS,
  type AdvertStep,
  type ListingStatus,
} from '@vehicles-marketplace/validation';
import {
  discardDraft,
  draftTitle,
  markListingSold,
  nextStep,
  saveStepPosition,
  sellerListings,
  startDraft,
  startPromotionCheckout,
  stepLabel,
  useAdvertWizard,
  useAdvertStepTracking,
  useDraftDetail,
  useDraftPromotion,
  useWizardAction,
  useWizardResource,
} from '@vehicles-marketplace/advert-wizard';
import { createId, money } from '@vehicles-marketplace/utils';
import { apiClient } from '../../_lib/api-client';
import { track } from '../../_lib/analytics';
import { useSession } from '../../_lib/auth-client';
import { VehicleLookupFlow } from '../vehicle-lookup/vehicle-lookup-flow';
import { AdvertForm, Completeness, DetailsForm, PriceForm, VehicleForm } from './forms';
import { PhotosForm } from './photos';
import { Alert, storage, type StepProps } from './shared';
import { CheckoutSummary, PackageChoice, PurchaseHistory } from '../payments';

const stepUrl = (id: string, step: AdvertStep) => `/sell/${encodeURIComponent(id)}/${step}`;

function SellerAccess({ children, verified = true }: { children: ReactNode; verified?: boolean }) {
  const session = useSession();
  if (session.isPending) return <p role="status">Loading account…</p>;
  if (!session.data)
    return (
      <div className="space-y-3">
        <p>Sign in to manage your adverts.</p>
        <Link href="/login" className={buttonVariants({})}>
          Log in
        </Link>
      </div>
    );
  if (verified && !session.data.user.emailVerified)
    return <p>Verify your email to create or edit an advert.</p>;
  return <div key={session.data.user.id}>{children}</div>;
}

export function AdvertWizardPage({
  id,
  segment,
  dealerId,
}: {
  id: string;
  segment?: string;
  dealerId?: string;
}) {
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-8">
      <nav aria-label="Selling" className="flex flex-wrap gap-4 text-sm">
        <Link className="underline" href="/sell">
          Sell my car
        </Link>
        <Link className="underline" href="/my-adverts">
          My Adverts
        </Link>
      </nav>
      <SellerAccess>
        {id === 'new' ? (
          <StartVehicle dealerId={dealerId} />
        ) : (
          <Wizard key={`${id}:${segment}`} id={id} segment={segment} />
        )}
      </SellerAccess>
    </main>
  );
}

function StartVehicle({ dealerId }: { dealerId?: string }) {
  const router = useRouter();
  const attempt = useRef<string | null>(null);
  const retry = useRef<(() => void) | undefined>(undefined);
  const action = useWizardAction();
  const started = useRef(false);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      track('SELL_STARTED');
    }
  }, []);
  function start(lookupId?: string) {
    retry.current = () => start(lookupId);
    void action.run(async () => {
      attempt.current ??= createId('lst');
      const result = await startDraft(apiClient, attempt.current, lookupId, dealerId);
      router.replace(stepUrl(result.listing.id, result.step));
    });
  }
  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-semibold">Vehicle</h1>
      <p className="text-textMuted">
        Find your car by registration or choose it from the catalogue.
      </p>
      {action.busy ? (
        <p role="status">Creating your draft…</p>
      ) : (
        <VehicleLookupFlow
          apiClient={apiClient}
          onLookup={(status) => track('REGISTRATION_LOOKUP', { properties: { status } })}
          onConfirmed={(result) => {
            track('VEHICLE_CONFIRMED', {
              derivativeId: result.selectedDerivativeId,
              properties: { matchedManually: result.matchedManually },
            });
            start(result.id);
          }}
          onManualFallback={({ lookupId }) => start(lookupId)}
        />
      )}
      {action.error && (
        <>
          <Alert>{action.error}</Alert>
          <Button variant="secondary" onClick={() => retry.current?.()}>
            Retry creating draft
          </Button>
        </>
      )}
    </section>
  );
}

function Wizard({ id, segment }: { id: string; segment?: string }) {
  const router = useRouter();
  const wizard = useAdvertWizard(apiClient, id, segment, storage);
  const { step, data, ready, remember } = wizard;
  const [published, setPublished] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const { begin: beginTracking, complete: completeTracking } = useAdvertStepTracking(
    track,
    id,
    data && ready && step === segment && !published ? step : undefined,
  );
  useEffect(beginTracking, [beginTracking]);
  useEffect(() => {
    if (ready && step && segment !== step) router.replace(stepUrl(id, step));
  }, [id, ready, router, segment, step]);
  useEffect(() => {
    if (step && step === segment) void remember(step);
  }, [remember, segment, step]);

  if (published)
    return (
      <section className="space-y-4">
        <h1 className="text-3xl font-semibold">Your advert is live</h1>
        <Link className={buttonVariants({})} href={`/listings/${id}`}>
          View advert
        </Link>
        <Link className="underline" href={`/my-adverts/${id}`}>
          Manage promotions and payments
        </Link>
        <Alert>{checkoutError}</Alert>
      </section>
    );
  if (wizard.error)
    return (
      <div className="space-y-3">
        <Alert>{wizard.error}</Alert>
        <Button variant="secondary" onClick={wizard.reload}>
          Retry
        </Button>
      </div>
    );
  if (!data || !ready || !step || segment !== step) return <p role="status">Loading draft…</p>;
  const available = ADVERT_STEPS.indexOf(data.step);
  const props: StepProps = {
    draft: data,
    track,
    async proceed() {
      if (step === 'publish') return;
      await wizard.complete(step);
      completeTracking();
      const next = nextStep(step);
      await wizard.remember(next);
      router.push(stepUrl(id, next));
    },
    async exit() {
      await saveStepPosition(apiClient, id, step);
      await wizard.remember(step);
      router.push('/my-adverts');
    },
  };
  const pages = {
    vehicle: VehicleForm,
    details: DetailsForm,
    photos: PhotosForm,
    advert: AdvertForm,
    price: PriceForm,
    review: Review,
    package: PackageStep,
    promotion: PromotionStep,
    checkout: CheckoutStep,
    publish: Publish,
  };
  const Current = pages[step];
  return (
    <section className="space-y-6">
      <ol aria-label="Advert progress" className="flex flex-wrap gap-2 border-b border-border pb-4">
        {ADVERT_STEPS.map((item, index) => (
          <li key={item} className="text-sm">
            {index <= available ? (
              <Link
                aria-current={item === step ? 'step' : undefined}
                href={stepUrl(id, item)}
                className={`block rounded-md px-3 py-2 ${item === step ? 'bg-primary font-semibold text-primaryForeground' : 'underline'}`}
              >
                {stepLabel[item]}
              </Link>
            ) : (
              <span className="block px-3 py-2 text-textMuted" aria-disabled="true">
                {stepLabel[item]}
              </span>
            )}
          </li>
        ))}
      </ol>
      <header>
        <h1 className="text-3xl font-semibold">{stepLabel[step]}</h1>
        {data.vehicleName && step !== 'vehicle' && (
          <p className="mt-1 text-textMuted">{data.vehicleName}</p>
        )}
      </header>
      {step === 'publish' ? (
        <Publish
          {...props}
          publish={async (packageId) => {
            await wizard.publish();
            completeTracking();
            track('ADVERT_PUBLISHED', { listingId: id, vehicleId: data.listing.vehicleId });
            setPublished(true);
            if (packageId) {
              try {
                const checkout = await startPromotionCheckout(apiClient, id, packageId);
                window.location.assign(checkout.url);
              } catch (error) {
                setCheckoutError(
                  error instanceof Error ? error.message : 'Unable to start checkout.',
                );
              }
            }
          }}
        />
      ) : (
        <Current {...props} />
      )}
    </section>
  );
}

function Review({ draft, proceed, exit }: StepProps) {
  const detail = useDraftDetail(apiClient, draft.listing.id);
  const action = useWizardAction();
  return (
    <div className="space-y-5">
      <p className="text-textMuted">Preview your advert as buyers will see it.</p>
      <Completeness listingId={draft.listing.id} />
      {detail.error ? (
        <>
          <Alert>{detail.error}</Alert>
          <Button variant="secondary" onClick={detail.reload}>
            Retry
          </Button>
        </>
      ) : detail.data ? (
        <VehicleDetail detail={detail.data} verified={false} preview />
      ) : (
        <p role="status">Loading preview…</p>
      )}
      <Alert>{action.error}</Alert>
      <div className="flex gap-3">
        <Button
          disabled={!detail.data || Boolean(detail.error)}
          loading={action.busy}
          onClick={() => void action.run(proceed)}
        >
          Choose package
        </Button>
        <Button variant="secondary" disabled={action.busy} onClick={() => void action.run(exit)}>
          Save draft
        </Button>
      </div>
    </div>
  );
}

function PackageStep(props: StepProps) {
  return <PromotionSelection {...props} mode="package" />;
}

function PromotionStep(props: StepProps) {
  return <PromotionSelection {...props} mode="promotion" />;
}

function PromotionSelection({
  draft,
  proceed,
  exit,
  mode,
}: StepProps & { mode: 'package' | 'promotion' }) {
  const choice = useDraftPromotion(storage, draft.listing.id);
  const action = useWizardAction();
  if (!choice.ready) return <p>Loading selection…</p>;
  return (
    <section className="space-y-4">
      <PackageChoice
        mode={mode}
        selection={choice.selection}
        onSelect={choice.select}
        busy={action.busy}
      />
      <Alert>{action.error}</Alert>
      <div className="flex gap-3">
        <Button
          loading={action.busy}
          onClick={() =>
            void action.run(async () => {
              await choice.save();
              await proceed();
            })
          }
        >
          Continue
        </Button>
        <Button
          variant="secondary"
          disabled={action.busy}
          onClick={() =>
            void action.run(async () => {
              await choice.save();
              await exit();
            })
          }
        >
          Save draft
        </Button>
      </div>
    </section>
  );
}

function CheckoutStep({ draft, proceed, exit }: StepProps) {
  const choice = useDraftPromotion(storage, draft.listing.id);
  const action = useWizardAction();
  if (!choice.ready) return <p>Loading selection…</p>;
  return (
    <section className="space-y-4">
      <CheckoutSummary selection={choice.selection} />
      <Alert>{action.error}</Alert>
      <div className="flex gap-3">
        <Button loading={action.busy} onClick={() => void action.run(proceed)}>
          Continue to publish
        </Button>
        <Button variant="secondary" disabled={action.busy} onClick={() => void action.run(exit)}>
          Save draft
        </Button>
      </div>
    </section>
  );
}

function Publish({
  draft,
  exit,
  publish,
}: StepProps & { publish?: (packageId: string) => Promise<void> }) {
  const action = useWizardAction();
  const choice = useDraftPromotion(storage, draft.listing.id);
  const selection = choice.selection;
  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-border p-5">
        <h2 className="text-xl font-semibold">{draft.listing.title}</h2>
        <p className="mt-1 text-textMuted">{money(draft.listing.pricePence)}</p>
      </div>
      {choice.ready && <CheckoutSummary selection={selection} />}
      <Alert>{action.error}</Alert>
      <div className="flex gap-3">
        <Button
          loading={action.busy}
          disabled={!publish || !choice.ready}
          onClick={() => {
            if (publish) void action.run(() => publish(selection));
          }}
        >
          {selection ? 'Publish and continue to checkout' : 'Publish advert'}
        </Button>
        <Button variant="secondary" disabled={action.busy} onClick={() => void action.run(exit)}>
          Save draft
        </Button>
      </div>
    </div>
  );
}

const filters: { status: ListingStatus; label: string }[] = [
  { status: 'DRAFT', label: 'Drafts' },
  { status: 'LIVE', label: 'Active' },
  { status: 'RESERVED', label: 'Reserved' },
  { status: 'PAUSED', label: 'Paused' },
  { status: 'SOLD', label: 'Sold' },
  { status: 'ARCHIVED', label: 'Archived' },
  { status: 'SUSPENDED', label: 'Suspended' },
];

export function MyAdvertsPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-5 px-4 py-8 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">My Adverts</h1>
        <Link className={buttonVariants({})} href="/sell/new/vehicle">
          Sell a car
        </Link>
      </div>
      <SellerAccess verified={false}>
        <Adverts />
        <PurchaseHistory />
      </SellerAccess>
    </main>
  );
}

function MarkSold({ id, onSold }: { id: string; onSold: () => void }) {
  const [open, setOpen] = useState(false);
  const [price, setPrice] = useState('');
  const action = useWizardAction();
  function close() {
    setOpen(false);
    setPrice('');
    action.clearError();
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (action.busy) return;
        if (next) setOpen(true);
        else close();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary">Mark as sold</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={!action.busy}>
        <DialogTitle>Mark this advert as sold?</DialogTitle>
        <DialogDescription>This closes the advert and removes it from search.</DialogDescription>
        <form
          className="mt-4 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void action.run(async () => {
              await markListingSold(apiClient, id, price);
              track('ADVERT_MARKED_SOLD', { listingId: id });
              close();
              onSold();
            });
          }}
        >
          <label className="block text-sm font-medium">
            What did it sell for? (£, optional)
            <Input
              inputMode="decimal"
              value={price}
              disabled={action.busy}
              onChange={(event) => setPrice(event.target.value)}
            />
          </label>
          <Alert>{action.error}</Alert>
          <DialogFooter>
            <Button type="button" variant="secondary" disabled={action.busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" loading={action.busy}>
              Mark as sold
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Adverts() {
  const session = useSession();
  const verified = session.data?.user.emailVerified;
  const [status, setStatus] = useState<ListingStatus>('DRAFT');
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<string>();
  const action = useWizardAction();
  const list = useWizardResource(
    useCallback((signal) => sellerListings(apiClient, status, page, signal), [status, page]),
  );
  return (
    <section className="space-y-5">
      <nav aria-label="Advert status" className="flex flex-wrap gap-2">
        {filters.map((filter) => (
          <Button
            key={filter.status}
            variant={filter.status === status ? 'primary' : 'secondary'}
            aria-pressed={filter.status === status}
            onClick={() => {
              setStatus(filter.status);
              setPage(1);
            }}
          >
            {filter.label}
          </Button>
        ))}
      </nav>
      {status === 'DRAFT' && (
        <p className="text-sm text-textMuted">Drafts are archived after 30 days without changes.</p>
      )}
      {list.error ? (
        <>
          <Alert>{list.error}</Alert>
          <Button variant="secondary" onClick={list.reload}>
            Retry
          </Button>
        </>
      ) : !list.data ? (
        <p role="status">Loading adverts…</p>
      ) : list.data.items.length === 0 ? (
        <p>
          No {filters.find((filter) => filter.status === status)?.label.toLowerCase()} adverts to
          show.
        </p>
      ) : (
        <ul className="space-y-3">
          {list.data.items.map((listing) => (
            <li
              key={listing.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4"
            >
              <div>
                <h2 className="font-semibold">{draftTitle(listing)}</h2>
                <p className="text-sm text-textMuted">
                  {listing.pricePence > 0 ? money(listing.pricePence) : 'Price pending'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {status === 'SUSPENDED' ? (
                  <p className="text-sm">
                    Suspended by moderation.{' '}
                    <Link href="/support" className="underline">
                      Contact support
                    </Link>
                  </p>
                ) : status === 'DRAFT' ? (
                  verified && (
                    <>
                      <Link href={`/sell/${listing.id}`} className={buttonVariants({})}>
                        Resume draft
                      </Link>
                      <Button variant="secondary" onClick={() => setTarget(listing.id)}>
                        Discard
                      </Button>
                    </>
                  )
                ) : (
                  <>
                    <Link
                      className="underline"
                      href={`/my-adverts/${encodeURIComponent(listing.id)}`}
                    >
                      Performance
                    </Link>
                    <Link className="underline" href={`/listings/${listing.id}`}>
                      View advert
                    </Link>
                    {verified && (listing.status === 'LIVE' || listing.status === 'RESERVED') && (
                      <MarkSold
                        id={listing.id}
                        onSold={() => {
                          if (page > 1 && list.data?.items.length === 1) setPage(page - 1);
                          else list.reload();
                        }}
                      />
                    )}
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {list.data && (page > 1 || page < list.data.totalPages) && (
        <div className="flex gap-2">
          <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <Button
            variant="secondary"
            disabled={page >= list.data.totalPages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(target)}
        onOpenChange={(open) => {
          if (!open) setTarget(undefined);
        }}
        title="Discard this draft?"
        description={action.error || 'This permanently removes the draft and its photos.'}
        confirmLabel="Discard draft"
        loading={action.busy}
        onConfirm={() => {
          if (!target) return;
          void action.run(async () => {
            await discardDraft(apiClient, storage, target);
            setTarget(undefined);
            if (page > 1 && list.data?.items.length === 1) setPage(page - 1);
            else list.reload();
          });
        }}
      />
    </section>
  );
}
