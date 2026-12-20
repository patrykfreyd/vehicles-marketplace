import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { getRandomBytes } from 'expo-crypto';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Button, Select } from '@vehicles-marketplace/ui-mobile';
import {
  ConfirmVehicleLookupResponseSchema,
  DerivativeCandidateSchema,
  DvlaLookupRequestSchema,
  DvlaLookupResultSchema,
  ModelCandidateSchema,
  PageResponseSchema,
  type DvlaLookupRequest,
  type DvlaLookupResult,
} from '@vehicles-marketplace/validation';
import {
  checked,
  startDraft,
  useWizardAction,
  useWizardResource,
} from '@vehicles-marketplace/advert-wizard';
import { createId } from '@vehicles-marketplace/utils';
import { apiClient } from '../../lib/api-client';
import { track } from '../../lib/analytics';
import { Alert, Copy, FormProvider, Panel, TextField } from './shared';

export function StartVehicle() {
  const router = useRouter();
  const { dealerId } = useLocalSearchParams<{ dealerId?: string }>();
  const started = useRef(false);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      track('SELL_STARTED');
    }
  }, []);
  const attempt = useRef<string | null>(null);
  const [lookup, setLookup] = useState<DvlaLookupResult>();
  const [model, setModel] = useState('');
  const [derivative, setDerivative] = useState('');
  const action = useWizardAction();
  const form = useForm<DvlaLookupRequest>({
    resolver: zodResolver(DvlaLookupRequestSchema),
    defaultValues: { registration: '' },
    mode: 'onChange',
  });
  const models = useWizardResource(
    useCallback(
      async (signal) => {
        if (!lookup?.matchedMakeId) return [];
        return PageResponseSchema(ModelCandidateSchema).parse(
          checked(
            await apiClient.GET('/api/v1/vehicle-lookup/{id}/model-candidates', {
              params: { path: { id: lookup.id }, query: { makeId: lookup.matchedMakeId } },
              signal,
            }),
          ),
        ).items;
      },
      [lookup],
    ),
    Boolean(lookup?.matchedMakeId),
  );
  const derivatives = useWizardResource(
    useCallback(
      async (signal) => {
        if (!lookup || !model) return [];
        return PageResponseSchema(DerivativeCandidateSchema).parse(
          checked(
            await apiClient.GET('/api/v1/vehicle-lookup/{id}/derivative-candidates', {
              params: { path: { id: lookup.id }, query: { modelId: model } },
              signal,
            }),
          ),
        ).items;
      },
      [lookup, model],
    ),
    Boolean(lookup && model),
  );

  async function start(lookupId?: string) {
    attempt.current ??= createId('lst', () => getRandomBytes(1)[0]! / 256);
    const result = await startDraft(apiClient, attempt.current, lookupId, dealerId);
    router.replace({
      pathname: '/sell/[listingId]/[step]',
      params: { listingId: result.listing.id, step: result.step },
    });
  }

  const find = form.handleSubmit(({ registration }) =>
    action.run(async () => {
      const response = await apiClient.POST('/api/v1/vehicle-lookup/dvla', {
        body: { registration },
      });
      track('REGISTRATION_LOOKUP', { properties: { status: response.response.status } });
      if (response.response.status === 404) {
        form.setError('registration', {
          type: 'server',
          message: 'We couldn’t find that registration.',
        });
        return;
      }
      setLookup(DvlaLookupResultSchema.parse(checked(response)));
    }),
  );

  async function confirm() {
    if (!lookup || !derivative) return;
    const result = ConfirmVehicleLookupResponseSchema.parse(
      checked(
        await apiClient.POST('/api/v1/vehicle-lookup/{id}/confirm', {
          params: { path: { id: lookup.id } },
          body: { derivativeId: derivative, matchedManually: false },
        }),
      ),
    );
    track('VEHICLE_CONFIRMED', {
      derivativeId: result.selectedDerivativeId,
      properties: { matchedManually: result.matchedManually },
    });
    await start(result.id);
  }

  return (
    <>
      <Copy kind="title">Vehicle</Copy>
      <Copy kind="muted">Find your car by registration or choose it from the catalogue.</Copy>
      {lookup ? (
        <Panel>
          <Copy kind="heading">
            {lookup.registration} · {lookup.make}
          </Copy>
          {lookup.yearOfManufacture && <Copy>Year of manufacture {lookup.yearOfManufacture}</Copy>}
          {!lookup.matchedMakeId ? (
            <Copy>Choose your make and model manually.</Copy>
          ) : (
            <>
              {models.error ? (
                <>
                  <Alert>{models.error}</Alert>
                  <Button variant="secondary" onPress={models.reload}>
                    Retry models
                  </Button>
                </>
              ) : models.data?.length ? (
                <Select
                  label="Model"
                  placeholder="Choose your model"
                  value={model}
                  options={models.data.map(({ id, name }) => ({ value: id, label: name }))}
                  onValueChange={(value) => {
                    setModel(value);
                    setDerivative('');
                  }}
                />
              ) : (
                <Copy>{models.data ? 'There are no matching models.' : 'Loading models…'}</Copy>
              )}
              {model &&
                (derivatives.error ? (
                  <>
                    <Alert>{derivatives.error}</Alert>
                    <Button variant="secondary" onPress={derivatives.reload}>
                      Retry derivatives
                    </Button>
                  </>
                ) : derivatives.data?.length ? (
                  <Select
                    label="Derivative"
                    placeholder="Confirm a generation and derivative"
                    value={derivative}
                    options={derivatives.data.map((item) => ({
                      value: item.id,
                      label: `${item.generationCode} · ${item.name}`,
                    }))}
                    onValueChange={setDerivative}
                  />
                ) : (
                  <Copy>
                    {derivatives.data
                      ? 'There are no matching derivatives.'
                      : 'Loading derivatives…'}
                  </Copy>
                ))}
              <Button
                loading={action.busy}
                disabled={!derivative || action.busy}
                onPress={() => void action.run(confirm)}
              >
                Confirm vehicle
              </Button>
            </>
          )}
          <Button
            variant="secondary"
            disabled={action.busy}
            onPress={() => {
              setLookup(undefined);
              setModel('');
              setDerivative('');
            }}
          >
            Change registration
          </Button>
        </Panel>
      ) : (
        <FormProvider {...form}>
          <TextField<DvlaLookupRequest>
            name="registration"
            label="Registration"
            uppercase
            editable={!action.busy}
          />
          <Button
            loading={action.busy}
            disabled={!form.formState.isValid || action.busy}
            onPress={() => void find()}
          >
            Find my car
          </Button>
        </FormProvider>
      )}
      <Alert>{action.error}</Alert>
      <Button
        variant="secondary"
        disabled={action.busy}
        onPress={() => void action.run(() => start(lookup?.id))}
      >
        Enter manually
      </Button>
    </>
  );
}
