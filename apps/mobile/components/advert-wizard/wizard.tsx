import { useCallback, useState, type ReactNode } from 'react';
import { Link, Stack, useFocusEffect, useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import {
  Button,
  ConfirmDialog,
  Input,
  Modal,
  ModalDescription,
  ModalFooter,
  ModalTitle,
  VehicleDetail,
  rnStyle,
  useTheme,
} from '@vehicles-marketplace/ui-mobile';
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
  stepLabel,
  useAdvertWizard,
  useAdvertStepTracking,
  useDraftDetail,
  useWizardAction,
  useWizardResource,
} from '@vehicles-marketplace/advert-wizard';
import { money } from '@vehicles-marketplace/utils';
import { apiClient } from '../../lib/api-client';
import { track } from '../../lib/analytics';
import { useSession } from '../../lib/auth-client';
import { AdvertForm, Completeness, DetailsForm, PriceForm, VehicleForm } from './forms';
import { PhotosForm } from './photos';
import { StartVehicle } from './lookup';
import { Alert, Copy, Panel, storage, type StepProps } from './shared';

function route(listingId: string, step: AdvertStep) {
  return { pathname: '/sell/[listingId]/[step]' as const, params: { listingId, step } };
}

function Layout({ title, children }: { title: string; children: ReactNode }) {
  const { tokens } = useTheme();
  return (
    <ScrollView
      style={rnStyle({ backgroundColor: tokens.background })}
      contentContainerStyle={rnStyle({ padding: 16, gap: 16, paddingBottom: 40 })}
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen options={{ title }} />
      {children}
    </ScrollView>
  );
}

function WizardLink({
  href,
  children,
}: {
  href: React.ComponentProps<typeof Link>['href'];
  children: string;
}) {
  const { tokens } = useTheme();
  return (
    <Link
      href={href}
      style={rnStyle({
        color: tokens.primary,
        textDecorationLine: 'underline',
        paddingVertical: 8,
      })}
    >
      {children}
    </Link>
  );
}

export function AdvertWizardScreen({ id, segment }: { id: string; segment?: string }) {
  const { data: session } = useSession();
  return (
    <Layout title="Sell a car">
      <View style={rnStyle({ flexDirection: 'row', gap: 16 })}>
        <WizardLink href="/">Marketplace</WizardLink>
        <WizardLink href="/my-adverts">My Adverts</WizardLink>
      </View>
      {!session ? (
        <>
          <Copy>Sign in to manage your adverts.</Copy>
          <WizardLink href="/login">Log in</WizardLink>
        </>
      ) : !session.user.emailVerified ? (
        <Copy>Verify your email to create or edit an advert.</Copy>
      ) : id === 'new' ? (
        <StartVehicle key={session.user.id} />
      ) : (
        <Wizard key={`${session.user.id}:${id}:${segment}`} id={id} segment={segment} />
      )}
    </Layout>
  );
}

function Wizard({ id, segment }: { id: string; segment?: string }) {
  const router = useRouter();
  const wizard = useAdvertWizard(apiClient, id, segment, storage);
  const { step, data, ready, remember, reload } = wizard;
  const [published, setPublished] = useState(false);
  const { begin: beginTracking, complete: completeTracking } = useAdvertStepTracking(
    track,
    id,
    data && ready && step === segment && !published ? step : undefined,
  );
  useFocusEffect(beginTracking);
  useFocusEffect(
    useCallback(() => {
      if (!ready || !step || published) return;
      if (segment !== step) router.replace(route(id, step));
      else void remember(step);
    }, [id, published, ready, remember, router, segment, step]),
  );
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );
  if (published)
    return (
      <>
        <Copy kind="title">Your advert is live</Copy>
        <WizardLink href={{ pathname: '/listings/[id]', params: { id } }}>View advert</WizardLink>
      </>
    );
  if (wizard.error)
    return (
      <>
        <Alert>{wizard.error}</Alert>
        <Button variant="secondary" onPress={reload}>
          Retry
        </Button>
      </>
    );
  if (!data || !ready || !step || segment !== step) return <Copy>Loading draft…</Copy>;

  const current = ADVERT_STEPS.indexOf(step);
  const available = ADVERT_STEPS.indexOf(data.step);
  const props: StepProps = {
    draft: data,
    track,
    async proceed() {
      if (step === 'publish') return;
      await wizard.complete(step);
      completeTracking();
      const next = nextStep(step);
      await remember(next);
      router.push(route(id, next));
    },
    async exit() {
      await saveStepPosition(apiClient, id, step);
      await remember(step);
      router.navigate('/my-adverts');
    },
  };
  const pages = {
    vehicle: VehicleForm,
    details: DetailsForm,
    photos: PhotosForm,
    advert: AdvertForm,
    price: PriceForm,
    review: Review,
    publish: Publish,
  };
  const Current = pages[step];
  return (
    <>
      <Copy kind="muted">
        Step {current + 1} of {ADVERT_STEPS.length}
      </Copy>
      <Copy kind="title">{stepLabel[step]}</Copy>
      {data.vehicleName && step !== 'vehicle' && <Copy kind="muted">{data.vehicleName}</Copy>}
      <View style={rnStyle({ flexDirection: 'row', flexWrap: 'wrap', gap: 6 })}>
        {ADVERT_STEPS.filter((_, index) => index <= available).map((item) => (
          <Button
            key={item}
            variant={item === step ? 'primary' : 'secondary'}
            disabled={item === step}
            accessibilityState={{ selected: item === step }}
            onPress={() => router.navigate(route(id, item))}
          >
            {stepLabel[item]}
          </Button>
        ))}
      </View>
      {step === 'publish' ? (
        <Publish
          {...props}
          publish={async () => {
            await wizard.publish();
            completeTracking();
            track('ADVERT_PUBLISHED', { listingId: id, vehicleId: data.listing.vehicleId });
            setPublished(true);
          }}
        />
      ) : (
        <Current {...props} />
      )}
    </>
  );
}

function Review({ draft, proceed, exit }: StepProps) {
  const detail = useDraftDetail(apiClient, draft.listing.id);
  const action = useWizardAction();
  return (
    <>
      <Copy kind="muted">Preview your advert as buyers will see it.</Copy>
      <Completeness listingId={draft.listing.id} />
      {detail.error ? (
        <>
          <Alert>{detail.error}</Alert>
          <Button variant="secondary" onPress={detail.reload}>
            Retry
          </Button>
        </>
      ) : detail.data ? (
        <VehicleDetail detail={detail.data} verified={false} preview />
      ) : (
        <Copy>Loading preview…</Copy>
      )}
      <Alert>{action.error}</Alert>
      <Button
        disabled={!detail.data || Boolean(detail.error)}
        loading={action.busy}
        onPress={() => void action.run(proceed)}
      >
        Continue to publish
      </Button>
      <Button variant="secondary" disabled={action.busy} onPress={() => void action.run(exit)}>
        Save draft
      </Button>
    </>
  );
}

function Publish({ draft, exit, publish }: StepProps & { publish?: () => Promise<void> }) {
  const action = useWizardAction();
  return (
    <>
      <Panel>
        <Copy kind="heading">{draft.listing.title}</Copy>
        <Copy>{money(draft.listing.pricePence)} · Free advert</Copy>
      </Panel>
      <Panel>
        <Copy kind="heading">Packages, promotion and checkout</Copy>
        <Copy kind="muted">Coming soon. You can publish a free advert today.</Copy>
      </Panel>
      <Alert>{action.error}</Alert>
      <Button
        loading={action.busy}
        disabled={!publish}
        onPress={() => {
          if (publish) void action.run(publish);
        }}
      >
        Publish advert
      </Button>
      <Button variant="secondary" disabled={action.busy} onPress={() => void action.run(exit)}>
        Save draft
      </Button>
    </>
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

export function MyAdvertsScreen() {
  const { data: session } = useSession();
  return (
    <Layout title="My Adverts">
      <Copy kind="title">My Adverts</Copy>
      <WizardLink href={route('new', 'vehicle')}>Sell a car</WizardLink>
      {session ? (
        <Adverts key={session.user.id} verified={session.user.emailVerified} />
      ) : (
        <>
          <Copy>Sign in to see your adverts.</Copy>
          <WizardLink href="/login">Log in</WizardLink>
        </>
      )}
    </Layout>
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
    <>
      <Button variant="secondary" onPress={() => setOpen(true)}>
        Mark as sold
      </Button>
      <Modal
        open={open}
        onOpenChange={(next) => {
          if (!next && !action.busy) close();
        }}
      >
        <ModalTitle>Mark this advert as sold?</ModalTitle>
        <ModalDescription>This closes the advert and removes it from search.</ModalDescription>
        <Copy>What did it sell for? (£, optional)</Copy>
        <Input
          accessibilityLabel="Sale price in pounds, optional"
          keyboardType="decimal-pad"
          editable={!action.busy}
          value={price}
          onChangeText={setPrice}
        />
        <Alert>{action.error}</Alert>
        <ModalFooter>
          <Button variant="secondary" disabled={action.busy} onPress={close}>
            Cancel
          </Button>
          <Button
            loading={action.busy}
            onPress={() =>
              void action.run(async () => {
                await markListingSold(apiClient, id, price);
                track('ADVERT_MARKED_SOLD', { listingId: id });
                close();
                onSold();
              })
            }
          >
            Mark as sold
          </Button>
        </ModalFooter>
      </Modal>
    </>
  );
}

function Adverts({ verified }: { verified: boolean }) {
  const [status, setStatus] = useState<ListingStatus>('DRAFT');
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<string>();
  const action = useWizardAction();
  const { data, error, reload } = useWizardResource(
    useCallback((signal) => sellerListings(apiClient, status, page, signal), [page, status]),
  );
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );
  return (
    <>
      <View style={rnStyle({ flexDirection: 'row', flexWrap: 'wrap', gap: 6 })}>
        {filters.map((item) => (
          <Button
            key={item.status}
            variant={item.status === status ? 'primary' : 'secondary'}
            accessibilityState={{ selected: item.status === status }}
            onPress={() => {
              setStatus(item.status);
              setPage(1);
            }}
          >
            {item.label}
          </Button>
        ))}
      </View>
      {status === 'DRAFT' && (
        <Copy kind="muted">Drafts are archived after 30 days without changes.</Copy>
      )}
      {error ? (
        <>
          <Alert>{error}</Alert>
          <Button variant="secondary" onPress={reload}>
            Retry
          </Button>
        </>
      ) : !data ? (
        <Copy>Loading adverts…</Copy>
      ) : !data.items.length ? (
        <Copy>
          No {filters.find((item) => item.status === status)?.label.toLowerCase()} adverts to show.
        </Copy>
      ) : (
        data.items.map((listing) => (
          <Panel key={listing.id}>
            <Copy kind="heading">{draftTitle(listing)}</Copy>
            <Copy kind="muted">
              {listing.pricePence > 0 ? money(listing.pricePence) : 'Price pending'}
            </Copy>
            {status === 'SUSPENDED' ? (
              <>
                <Copy>Suspended by moderation.</Copy>
                <WizardLink href="/support">Contact support</WizardLink>
              </>
            ) : status === 'DRAFT' ? (
              verified && (
                <>
                  <WizardLink
                    href={{ pathname: '/sell/[listingId]', params: { listingId: listing.id } }}
                  >
                    Resume draft
                  </WizardLink>
                  <Button variant="secondary" onPress={() => setTarget(listing.id)}>
                    Discard
                  </Button>
                </>
              )
            ) : (
              <>
                <WizardLink
                  href={{ pathname: '/my-adverts/[listingId]', params: { listingId: listing.id } }}
                >
                  Performance
                </WizardLink>
                <WizardLink href={{ pathname: '/listings/[id]', params: { id: listing.id } }}>
                  View advert
                </WizardLink>
                {verified && (listing.status === 'LIVE' || listing.status === 'RESERVED') && (
                  <MarkSold
                    id={listing.id}
                    onSold={() => {
                      if (page > 1 && data.items.length === 1) setPage(page - 1);
                      else reload();
                    }}
                  />
                )}
              </>
            )}
          </Panel>
        ))
      )}
      {data && (page > 1 || page < data.totalPages) && (
        <View style={rnStyle({ flexDirection: 'row', gap: 8 })}>
          <Button variant="secondary" disabled={page === 1} onPress={() => setPage(page - 1)}>
            Previous
          </Button>
          <Button
            variant="secondary"
            disabled={page >= data.totalPages}
            onPress={() => setPage(page + 1)}
          >
            Next
          </Button>
        </View>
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
            if (page > 1 && data?.items.length === 1) setPage(page - 1);
            else reload();
          });
        }}
      />
    </>
  );
}
